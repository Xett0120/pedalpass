-- Admin corrections to student records. Identity corrections require a fresh verification.
create or replace function public.edit_student_record(
  p_student uuid, p_name text, p_student_number text, p_course text, p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  student profiles%rowtype;
  identity_changed boolean;
begin
  if my_role() is distinct from 'admin' then
    raise exception 'Only admins can edit student records';
  end if;
  if coalesce(length(trim(p_name)), 0) not between 1 and 160
    or coalesce(trim(p_student_number), '') !~ '^[0-9]{4}-[0-9]{5}$'
    or coalesce(length(trim(p_course)), 0) not between 1 and 100
    or coalesce(length(trim(p_reason)), 0) not between 1 and 500 then
    raise exception 'Enter a name, a valid student number, a course, and a reason';
  end if;

  select * into student from profiles
    where id = p_student and role = 'user' and member_type = 'student'
    for update;
  if not found then raise exception 'Student record not found'; end if;

  identity_changed := student.name is distinct from trim(p_name)
    or student.student_id is distinct from trim(p_student_number);
  if not identity_changed and student.course is not distinct from trim(p_course) then return; end if;

  update profiles set
    name = trim(p_name),
    student_id = trim(p_student_number),
    course = trim(p_course),
    verification_status = case when identity_changed then 'needs_documents' else verification_status end,
    is_verified = case when identity_changed then false else is_verified end,
    submitted_at = case when identity_changed then null else submitted_at end,
    reviewed_at = case when identity_changed then null else reviewed_at end,
    reviewed_by = case when identity_changed then null else reviewed_by end,
    rejection_reason = case when identity_changed then null else rejection_reason end
  where id = student.id;

  perform log_activity('student_record_edited',
    case when identity_changed then 'Documents needed' else 'Updated' end,
    null, student.id, trim(p_reason));
end $$;

revoke execute on function public.edit_student_record(uuid, text, text, text, text) from public, anon;
grant execute on function public.edit_student_record(uuid, text, text, text, text) to authenticated;
