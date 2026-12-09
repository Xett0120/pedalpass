-- Retire manual identity approval while preserving existing verified accounts.
drop function if exists public.submit_verification();
drop function if exists public.review_verification(uuid, boolean, text);

-- Verification photos can only be written by the verification function.
drop policy if exists "verification: upload own" on storage.objects;
drop policy if exists "verification: replace own" on storage.objects;

create function public.complete_identity_verification(p_user_id uuid, p_member_type text, p_school_id text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('pedalpass.trusted_update', 'on', true);

  update profiles
  set verification_status = 'approved',
      is_verified = true,
      consent_at = coalesce(consent_at, now()),
      submitted_at = now(),
      reviewed_at = now(),
      reviewed_by = null,
      rejection_reason = null
  where id = p_user_id
    and member_type::text = p_member_type
    and student_id = p_school_id
    and verification_status in ('needs_documents', 'pending_review', 'rejected');

  if not found and not exists (
    select 1 from profiles where id = p_user_id
      and member_type::text = p_member_type and student_id = p_school_id
      and verification_status = 'approved'
  ) then
    raise exception 'Account details changed during verification';
  end if;
end;
$$;

revoke execute on function public.complete_identity_verification(uuid, text, text) from public, anon, authenticated;
grant execute on function public.complete_identity_verification(uuid, text, text) to service_role;

-- A verified rider cannot replace the school number used by the identity check.
create function public.protect_verified_school_number()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and my_role() is distinct from 'admin'
     and new.student_id is distinct from old.student_id then
    raise exception 'Your school number cannot be changed here';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_school_number
before update of student_id on public.profiles
for each row execute function public.protect_verified_school_number();
