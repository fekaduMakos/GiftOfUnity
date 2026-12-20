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
grant select, insert on public.announcements to authenticated;

alter table public.member_messages enable row level security;
alter table public.message_replies enable row level security;
alter table public.announcements enable row level security;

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
