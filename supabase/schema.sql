-- Gift of Unity: initial Supabase schema and Row Level Security
-- Run this in Supabase SQL Editor on a NEW project. If you already created tables,
-- compare this file with your existing schema before running to avoid duplicate objects.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  username text,
  role text not null default 'member' check (role in ('admin','member')),
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

create unique index if not exists profiles_username_unique
on public.profiles (lower(username))
where username is not null;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  description text default '',
  event_date date,
  status text not null default 'draft' check (status in ('draft','registration_open','registration_closed','assignments_generated','reveal_open','completed','cancelled')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.event_participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique(event_id,user_id)
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  giver_id uuid not null references public.profiles(id),
  receiver_id uuid not null references public.profiles(id),
  revealed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(event_id,giver_id),
  unique(event_id,receiver_id),
  check(giver_id <> receiver_id),
  foreign key(event_id,giver_id) references public.event_participants(event_id,user_id),
  foreign key(event_id,receiver_id) references public.event_participants(event_id,user_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.member_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (char_length(btrim(subject)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table if not exists public.message_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.member_messages(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists member_messages_sender_created_idx
on public.member_messages (sender_id, created_at desc);

create index if not exists message_replies_message_created_idx
on public.message_replies (message_id, created_at);

create index if not exists announcements_created_idx
on public.announcements (created_at desc);

grant select, insert on public.member_messages to authenticated;
grant select, insert on public.message_replies to authenticated;
grant select, insert, update, delete on public.announcements to authenticated;

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  event_id uuid references public.events(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.gift_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  interests text default '',
  notes text default '',
  updated_at timestamptz not null default now()
);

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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_approved_member()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.profiles p where p.id = auth.uid() and p.approval_status='approved');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.profiles p where p.id = auth.uid() and p.role='admin' and p.approval_status='approved');
$$;

create or replace function public.get_event_participant_stats(p_event_id uuid)
returns table(participant_count integer, assignment_count integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.approval_status = 'approved'
  ) then
    raise exception 'Approved membership is required to view event counts.';
  end if;

  return query
  select
    (
      select count(*)::integer
      from public.event_participants ep
      join public.profiles p on p.id = ep.user_id
      where ep.event_id = p_event_id
        and p.approval_status = 'approved'
    ),
    (
      select count(*)::integer
      from public.assignments a
      join public.profiles giver_profile on giver_profile.id = a.giver_id
      join public.profiles recipient_profile on recipient_profile.id = a.receiver_id
      where a.event_id = p_event_id
        and giver_profile.approval_status = 'approved'
        and recipient_profile.approval_status = 'approved'
    );
end;
$$;

create or replace function public.generate_event_assignments(p_event_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_participants uuid[];
  v_participant_count integer;
  v_existing_count integer;
  v_has_inactive_assignments boolean;
  v_index integer;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.approval_status = 'approved'
  ) then
    raise exception 'Only an approved administrator can generate gift assignments.';
  end if;

  select e.status
  into v_status
  from public.events e
  where e.id = p_event_id
  for update;

  if not found then
    raise exception 'Event not found.';
  end if;

  if v_status not in (
    'registration_closed',
    'assignments_generated',
    'reveal_open'
  ) then
    raise exception 'Close event registration before generating assignments.';
  end if;

  perform p.id
  from public.event_participants ep
  join public.profiles p on p.id = ep.user_id
  where ep.event_id = p_event_id
  order by p.id
  for update of p;

  select array_agg(ep.user_id order by random())
  into v_participants
  from public.event_participants ep
  join public.profiles p on p.id = ep.user_id
  where ep.event_id = p_event_id
    and p.approval_status = 'approved';

  v_participant_count := coalesce(array_length(v_participants, 1), 0);

  if v_participant_count < 2 then
    raise exception 'At least two approved members must join before assignments can be generated.';
  end if;

  select exists (
    select 1
    from public.assignments a
    join public.profiles giver_profile on giver_profile.id = a.giver_id
    join public.profiles recipient_profile on recipient_profile.id = a.receiver_id
    where a.event_id = p_event_id
      and (
        giver_profile.approval_status <> 'approved'
        or recipient_profile.approval_status <> 'approved'
      )
  )
  into v_has_inactive_assignments;

  if v_has_inactive_assignments then
    delete from public.assignments
    where event_id = p_event_id;
  end if;

  select count(*)::integer
  into v_existing_count
  from public.assignments a
  where a.event_id = p_event_id;

  if v_existing_count > 0 then
    if v_existing_count = v_participant_count then
      if v_status <> 'reveal_open' then
        update public.events
        set status = 'assignments_generated'
        where id = p_event_id;
      end if;
      return v_participant_count;
    end if;

    raise exception 'Some assignments already exist. Contact the administrator before retrying.';
  end if;

  for v_index in 1..v_participant_count loop
    insert into public.assignments(event_id, giver_id, receiver_id)
    values (
      p_event_id,
      v_participants[v_index],
      v_participants[case
        when v_index = v_participant_count then 1
        else v_index + 1
      end]
    );
  end loop;

  update public.events
  set status = 'assignments_generated'
  where id = p_event_id;

  return v_participant_count;
end;
$$;

create or replace function public.get_event_assignments_admin(p_event_id uuid)
returns table(
  giver_id uuid,
  giver_name text,
  giver_username text,
  recipient_name text,
  recipient_username text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.approval_status = 'approved'
  ) then
    raise exception 'Only an approved administrator can view all gift assignments.';
  end if;

  return query
  select
    a.giver_id,
    coalesce(nullif(giver_profile.full_name, ''), 'Member'),
    coalesce(giver_profile.username, ''),
    coalesce(nullif(recipient_profile.full_name, ''), 'Member'),
    coalesce(recipient_profile.username, '')
  from public.assignments a
  join public.profiles giver_profile on giver_profile.id = a.giver_id
  join public.profiles recipient_profile on recipient_profile.id = a.receiver_id
  where a.event_id = p_event_id
    and giver_profile.approval_status = 'approved'
    and recipient_profile.approval_status = 'approved'
  order by
    lower(coalesce(giver_profile.full_name, '')),
    lower(coalesce(giver_profile.username, ''));
end;
$$;

create or replace function public.get_my_gift_recipient(p_event_id uuid)
returns table(recipient_name text)
language sql stable security definer set search_path = ''
as $$
  select coalesce(nullif(p.full_name, ''), 'Member')
  from public.assignments a
  join public.events e on e.id = a.event_id
  join public.profiles p on p.id = a.receiver_id
  where a.event_id = p_event_id
    and a.giver_id = auth.uid()
    and p.approval_status = 'approved'
    and e.status in ('registration_closed', 'assignments_generated', 'reveal_open', 'completed')
    and (
      select count(*)
      from public.assignments event_assignments
      join public.profiles giver_profile
        on giver_profile.id = event_assignments.giver_id
      join public.profiles recipient_profile
        on recipient_profile.id = event_assignments.receiver_id
      where event_assignments.event_id = p_event_id
        and giver_profile.approval_status = 'approved'
        and recipient_profile.approval_status = 'approved'
    ) = (
      select count(*)
      from public.event_participants event_members
      join public.profiles member_profile
        on member_profile.id = event_members.user_id
      where event_members.event_id = p_event_id
        and member_profile.approval_status = 'approved'
    )
    and (
      select count(*)
      from public.event_participants event_members
      join public.profiles member_profile
        on member_profile.id = event_members.user_id
      where event_members.event_id = p_event_id
        and member_profile.approval_status = 'approved'
    ) >= 2
    and exists (
      select 1
      from public.profiles member_profile
      where member_profile.id = auth.uid()
        and member_profile.approval_status = 'approved'
    )
  limit 1;
$$;

revoke all on function public.get_event_participant_stats(uuid) from public;
revoke all on function public.generate_event_assignments(uuid) from public;
revoke all on function public.get_event_assignments_admin(uuid) from public;
revoke all on function public.get_my_gift_recipient(uuid) from public;
grant execute on function public.get_event_participant_stats(uuid) to authenticated;
grant execute on function public.generate_event_assignments(uuid) to authenticated;
grant execute on function public.get_event_assignments_admin(uuid) to authenticated;
grant execute on function public.get_my_gift_recipient(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.event_participants enable row level security;
alter table public.assignments enable row level security;
alter table public.notifications enable row level security;
alter table public.member_messages enable row level security;
alter table public.message_replies enable row level security;
alter table public.announcements enable row level security;
alter table public.activity_logs enable row level security;
alter table public.gift_preferences enable row level security;

drop policy if exists "profile read own or admin" on public.profiles;
create policy "profile read own or admin" on public.profiles for select to authenticated
using (id=auth.uid() or public.is_admin());

drop policy if exists "admin update profiles" on public.profiles;
create policy "admin update profiles" on public.profiles for update to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "approved members read events" on public.events;
create policy "approved members read events" on public.events for select to authenticated
using (public.is_approved_member() or public.is_admin());

drop policy if exists "admin insert events" on public.events;
create policy "admin insert events" on public.events for insert to authenticated
with check (public.is_admin() and created_by=auth.uid());

drop policy if exists "admin update events" on public.events;
create policy "admin update events" on public.events for update to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin delete events" on public.events;
create policy "admin delete events" on public.events for delete to authenticated
using (public.is_admin());

drop policy if exists "participants read own or admin" on public.event_participants;
create policy "participants read own or admin" on public.event_participants for select to authenticated
using (user_id=auth.uid() or public.is_admin());

drop policy if exists "approved member joins open event" on public.event_participants;
create policy "approved member joins open event" on public.event_participants for insert to authenticated
with check (
  user_id=auth.uid() and public.is_approved_member() and
  exists(select 1 from public.events e where e.id=event_id and e.status='registration_open')
);

drop policy if exists "own assignment reveal" on public.assignments;
create policy "own assignment reveal" on public.assignments
for select to authenticated
using (
  giver_id = auth.uid()
  and exists (
    select 1
    from public.profiles giver_profile
    where giver_profile.id = auth.uid()
      and giver_profile.approval_status = 'approved'
  )
  and exists (
    select 1
    from public.profiles recipient_profile
    where recipient_profile.id = assignments.receiver_id
      and recipient_profile.approval_status = 'approved'
  )
  and exists (
    select 1
    from public.events e
    where e.id = event_id
      and e.status in (
        'registration_closed',
        'assignments_generated',
        'reveal_open',
        'completed'
      )
  )
);

drop policy if exists "own notifications" on public.notifications;
create policy "own notifications" on public.notifications for select to authenticated
using (user_id=auth.uid());

drop policy if exists "own notification update" on public.notifications;
create policy "own notification update" on public.notifications for update to authenticated
using (user_id=auth.uid()) with check (user_id=auth.uid());

drop policy if exists "member messages read own or admin" on public.member_messages;
create policy "member messages read own or admin" on public.member_messages
for select to authenticated
using (
  sender_id = auth.uid() or exists (
    select 1
    from public.profiles admin_profile
    where admin_profile.id = auth.uid()
      and admin_profile.role = 'admin'
      and admin_profile.approval_status = 'approved'
  )
);

drop policy if exists "members create own messages" on public.member_messages;
create policy "members create own messages" on public.member_messages
for insert to authenticated
with check (
  sender_id = auth.uid() and exists (
    select 1 from public.profiles p where p.id = auth.uid()
  )
);

drop policy if exists "message participants read replies" on public.message_replies;
create policy "message participants read replies" on public.message_replies
for select to authenticated
using (
  exists (
    select 1
    from public.member_messages m
    where m.id = message_replies.message_id
      and (
        m.sender_id = auth.uid() or exists (
          select 1
          from public.profiles admin_profile
          where admin_profile.id = auth.uid()
            and admin_profile.role = 'admin'
            and admin_profile.approval_status = 'approved'
        )
      )
  )
);

drop policy if exists "message participants reply" on public.message_replies;
create policy "message participants reply" on public.message_replies
for insert to authenticated
with check (
  sender_id = auth.uid() and exists (
    select 1 from public.profiles p where p.id = auth.uid()
  ) and exists (
    select 1
    from public.member_messages m
    where m.id = message_replies.message_id
      and (
        m.sender_id = auth.uid() or exists (
          select 1
          from public.profiles admin_profile
          where admin_profile.id = auth.uid()
            and admin_profile.role = 'admin'
            and admin_profile.approval_status = 'approved'
        )
      )
  )
);

drop policy if exists "members read announcements" on public.announcements;
create policy "members read announcements" on public.announcements
for select to authenticated
using (
  exists (select 1 from public.profiles p where p.id = auth.uid())
);

drop policy if exists "admins publish announcements" on public.announcements;
create policy "admins publish announcements" on public.announcements
for insert to authenticated
with check (
  author_id = auth.uid() and exists (
    select 1
    from public.profiles admin_profile
    where admin_profile.id = auth.uid()
      and admin_profile.role = 'admin'
      and admin_profile.approval_status = 'approved'
  )
);

drop policy if exists "admins edit announcements" on public.announcements;
create policy "admins edit announcements" on public.announcements
for update to authenticated
using (
  exists (
    select 1
    from public.profiles admin_profile
    where admin_profile.id = auth.uid()
      and admin_profile.role = 'admin'
      and admin_profile.approval_status = 'approved'
  )
)
with check (
  exists (
    select 1
    from public.profiles admin_profile
    where admin_profile.id = auth.uid()
      and admin_profile.role = 'admin'
      and admin_profile.approval_status = 'approved'
  )
);

drop policy if exists "admins delete announcements" on public.announcements;
create policy "admins delete announcements" on public.announcements
for delete to authenticated
using (
  exists (
    select 1
    from public.profiles admin_profile
    where admin_profile.id = auth.uid()
      and admin_profile.role = 'admin'
      and admin_profile.approval_status = 'approved'
  )
);

drop policy if exists "own preferences all" on public.gift_preferences;
create policy "own preferences all" on public.gift_preferences for all to authenticated
using (user_id=auth.uid()) with check (user_id=auth.uid());

drop policy if exists "admin read activity logs" on public.activity_logs;
create policy "admin read activity logs" on public.activity_logs for select to authenticated
using (public.is_admin());

-- No client-side INSERT/UPDATE/DELETE policy is intentionally granted on assignments.
-- Assignment generation and reveal should be implemented as secured database functions.
-- Bootstrap the first admin manually after that person has registered:
-- UPDATE public.profiles SET role='admin', approval_status='approved'
-- WHERE username='YOUR_USERNAME';
