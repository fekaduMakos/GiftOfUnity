-- Store usernames directly in public profiles instead of exposing auth emails.
alter table public.profiles
add column if not exists username text;

update public.profiles p
set username = lower(trim(u.raw_user_meta_data->>'username'))
from auth.users u
where p.id = u.id
  and p.username is null
  and nullif(trim(u.raw_user_meta_data->>'username'), '') is not null;

create unique index if not exists profiles_username_unique
on public.profiles (lower(username))
where username is not null;

alter table public.profiles
drop column if exists email;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id,full_name,username,role,approval_status)
  values(
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name',''),
    nullif(lower(trim(new.raw_user_meta_data->>'username')), ''),
    'member',
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
