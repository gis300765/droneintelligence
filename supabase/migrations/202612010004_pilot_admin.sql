create table public.platform_administrators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.platform_administrators enable row level security;
revoke all on public.platform_administrators from public, anon, authenticated;

create function public.list_pilot_accounts()
returns table (user_id uuid, email text, registered_at timestamptz, quota_bytes bigint, allocated_bytes bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.platform_administrators a where a.user_id = (select auth.uid())
  ) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text, u.created_at, w.quota_bytes, coalesce(usage.total_bytes, 0)::bigint
    from auth.users u
    left join public.workspaces w on w.personal_owner_id = u.id
    left join lateral (
      select sum(l.byte_count) as total_bytes
      from public.workspace_upload_ledger l where l.workspace_id = w.id
    ) usage on true
    order by u.created_at desc, u.id;
end;
$$;
revoke all on function public.list_pilot_accounts() from public, anon, authenticated;
grant execute on function public.list_pilot_accounts() to authenticated;
