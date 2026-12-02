create table public.pilot_allowed_accounts (
  email text primary key check (email = lower(trim(email)) and email <> '')
);
alter table public.pilot_allowed_accounts enable row level security;
revoke all on public.pilot_allowed_accounts from public, anon, authenticated;

create function public.check_drone_pilot_signup()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.email is null or not exists (
    select 1 from public.pilot_allowed_accounts p where p.email = lower(trim(new.email))
  ) then
    raise exception 'Piloto por invitación' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.check_drone_pilot_signup() from public, anon, authenticated;
create trigger drone_allowlisted_signup
  before insert on auth.users
  for each row execute function public.check_drone_pilot_signup();
