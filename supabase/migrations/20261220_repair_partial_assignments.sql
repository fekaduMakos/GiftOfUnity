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

  if v_existing_count = v_participant_count then
    if v_status <> 'reveal_open' then
      update public.events
      set status = 'assignments_generated'
      where id = p_event_id;
    end if;
    return v_participant_count;
  end if;

  if v_existing_count > 0 then
    delete from public.assignments
    where event_id = p_event_id;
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
