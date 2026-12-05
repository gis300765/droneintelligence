-- Personal workspaces and an atomic quota ledger for the upload service.
alter table public.workspaces
  add column personal_owner_id uuid unique references auth.users(id) on delete cascade,
  add column quota_bytes bigint not null default 10000000000 check (quota_bytes >= 0);

create function public.provision_personal_drone_workspace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  personal_workspace uuid;
begin
  insert into public.workspaces (name, personal_owner_id)
  values ('Mi espacio', new.id)
  on conflict (personal_owner_id) do nothing
  returning id into personal_workspace;

  if personal_workspace is not null then
    insert into public.workspace_members (workspace_id, user_id, role)
    values (personal_workspace, new.id, 'editor');
  end if;
  return new;
end;
$$;
revoke all on function public.provision_personal_drone_workspace() from public, anon, authenticated;

create trigger drone_personal_workspace_on_signup
  after insert on auth.users
  for each row execute function public.provision_personal_drone_workspace();

with created as (
  insert into public.workspaces (name, personal_owner_id)
  select 'Mi espacio', id from auth.users
  on conflict (personal_owner_id) do nothing
  returning id, personal_owner_id
)
insert into public.workspace_members (workspace_id, user_id, role)
select id, personal_owner_id, 'editor' from created;

create table public.workspace_upload_ledger (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  object_path text not null unique,
  byte_count bigint not null check (byte_count > 0),
  committed boolean not null default false,
  created_at timestamptz not null default now()
);
create index workspace_upload_ledger_workspace_idx on public.workspace_upload_ledger (workspace_id);
alter table public.workspace_upload_ledger enable row level security;
revoke all on public.workspace_upload_ledger from public, anon, authenticated;
grant select, delete on public.workspace_upload_ledger to service_role;
grant update (committed) on public.workspace_upload_ledger to service_role;

-- Only a trusted upload endpoint can reserve bytes. It must pass the verified
-- user's ID and a size measured from the request, not a browser-provided total.
create function public.reserve_workspace_upload(
  actor_id uuid, project_id uuid, upload_id uuid, requested_bytes bigint
)
returns public.workspace_upload_ledger
language plpgsql
security definer
set search_path = ''
as $$
declare
  workspace_record public.workspaces;
  usage_bytes numeric;
  entry public.workspace_upload_ledger;
  requested_path text;
begin
  if actor_id is null or project_id is null or upload_id is null
      or requested_bytes is null or requested_bytes <= 0 then
    raise exception 'Invalid upload request' using errcode = '22023';
  end if;

  select w.* into workspace_record
  from public.workspaces w
  join public.workspace_projects p on p.workspace_id = w.id
  join public.workspace_members m on m.workspace_id = w.id
  where p.id = project_id and m.user_id = actor_id
    and m.role in ('admin', 'editor')
  for update of w;

  if not found then
    raise exception 'Project unavailable' using errcode = '42501';
  end if;

  requested_path := workspace_record.id::text || '/' || project_id::text || '/' || upload_id::text;
  select * into entry from public.workspace_upload_ledger where id = upload_id;
  if found then
    if entry.object_path <> requested_path or entry.byte_count <> requested_bytes then
      raise exception 'Upload ID already in use' using errcode = '22023';
    end if;
    return entry;
  end if;

  select coalesce(sum(byte_count), 0) into usage_bytes
  from public.workspace_upload_ledger where workspace_id = workspace_record.id;

  if usage_bytes + requested_bytes > workspace_record.quota_bytes then
    raise exception 'Storage limit exceeded' using errcode = 'P0001';
  end if;

  insert into public.workspace_upload_ledger (id, workspace_id, object_path, byte_count)
  values (upload_id, workspace_record.id, requested_path, requested_bytes)
  returning * into entry;
  return entry;
end;
$$;
revoke all on function public.reserve_workspace_upload(uuid, uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.reserve_workspace_upload(uuid, uuid, uuid, bigint)
  to service_role;

create function public.workspace_storage_summary(requested_workspace uuid)
returns table (quota_bytes bigint, used_bytes bigint, reserved_bytes bigint, available_bytes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select w.quota_bytes,
    coalesce(sum(l.byte_count) filter (where l.committed), 0)::bigint,
    coalesce(sum(l.byte_count) filter (where not l.committed), 0)::bigint,
    greatest(w.quota_bytes - coalesce(sum(l.byte_count), 0), 0)::bigint
  from public.workspaces w
  join public.workspace_members m on m.workspace_id = w.id and m.user_id = (select auth.uid())
  left join public.workspace_upload_ledger l on l.workspace_id = w.id
  where w.id = requested_workspace
  group by w.id;
$$;
revoke all on function public.workspace_storage_summary(uuid) from public, anon, authenticated;
grant execute on function public.workspace_storage_summary(uuid) to authenticated;

-- Direct browser uploads could bypass reservations. Keep writes disabled until
-- the authenticated upload service can reserve, verify and finalize each upload.
drop policy workspace_files_upload on storage.objects;
