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
    and e.status in (
      'registration_closed',
      'assignments_generated',
      'reveal_open',
      'completed'
    )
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
