-- One-tap student poll ("What wastes most of your time on campus?").
-- Answers reuse problem_reports, so they stay anonymous, rate-limited and
-- readable only by staff with report.manage. Only a new category is allowed.
alter table public.problem_reports drop constraint if exists problem_reports_category_check;
alter table public.problem_reports add constraint problem_reports_category_check
  check (category in ('wrong_location', 'blocked_path', 'wrong_directions', 'wrong_info', 'accessibility', 'other', 'feedback_poll'));

-- A lecture hall answering at once must not use up the limit for real problem
-- reports, so poll answers are counted separately (300 per 10 minutes).
create or replace function public.submit_problem_report(
  p_university uuid, p_category text, p_message text,
  p_room uuid default null, p_node uuid default null, p_from uuid default null, p_to uuid default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.can_read_university(p_university) then
    raise exception 'university not found' using errcode = '42501';
  end if;
  if (select count(*) from public.problem_reports
      where university_id = p_university and created_at > now() - interval '10 minutes'
        and (category = 'feedback_poll') = (p_category = 'feedback_poll'))
      >= (case when p_category = 'feedback_poll' then 300 else 30 end) then
    raise exception 'too many reports, try again later' using errcode = '54000';
  end if;
  insert into public.problem_reports (university_id, category, message, room_id, node_id, route_from_node_id, route_to_node_id)
  values (p_university, p_category, btrim(p_message), p_room, p_node, p_from, p_to)
  returning id into v_id;
  return v_id;
end $$;
