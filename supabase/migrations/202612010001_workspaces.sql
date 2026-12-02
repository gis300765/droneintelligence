create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120)
);
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('admin', 'editor', 'reader')),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id, workspace_id);
create table public.workspace_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create index workspace_projects_workspace_idx on public.workspace_projects (workspace_id);

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_projects enable row level security;
revoke all on public.workspaces, public.workspace_members, public.workspace_projects from anon, authenticated;
grant select on public.workspaces, public.workspace_members, public.workspace_projects to authenticated;
grant insert (workspace_id, name) on public.workspace_projects to authenticated;

create policy members_own on public.workspace_members for select to authenticated
  using (user_id = (select auth.uid()));
create policy workspaces_member on public.workspaces for select to authenticated
  using (exists (select 1 from public.workspace_members m where m.workspace_id = workspaces.id and m.user_id = (select auth.uid())));
create policy projects_member on public.workspace_projects for select to authenticated
  using (exists (select 1 from public.workspace_members m where m.workspace_id = workspace_projects.workspace_id and m.user_id = (select auth.uid())));
create policy projects_writer on public.workspace_projects for insert to authenticated
  with check (exists (select 1 from public.workspace_members m where m.workspace_id = workspace_projects.workspace_id
    and m.user_id = (select auth.uid()) and m.role in ('admin', 'editor')));

insert into storage.buckets (id, name, public) values ('drone-workspaces', 'drone-workspaces', false);
create policy workspace_files_read on storage.objects for select to authenticated
  using (bucket_id = 'drone-workspaces' and exists (
    select 1 from public.workspace_projects p
    join public.workspace_members m on m.workspace_id = p.workspace_id
    where p.workspace_id::text = (storage.foldername(name))[1]
      and p.id::text = (storage.foldername(name))[2] and m.user_id = (select auth.uid())
  ));
create policy workspace_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'drone-workspaces' and array_length(storage.foldername(name), 1) = 2 and exists (
    select 1 from public.workspace_projects p
    join public.workspace_members m on m.workspace_id = p.workspace_id
    where p.workspace_id::text = (storage.foldername(name))[1]
      and p.id::text = (storage.foldername(name))[2] and m.user_id = (select auth.uid())
      and m.role in ('admin', 'editor')
  ));
