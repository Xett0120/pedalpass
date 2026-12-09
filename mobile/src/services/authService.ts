/**
 * Sign in / sign up with Supabase Auth.
 *
 * Sign-up flow: signUp() → Supabase emails a 6-digit code → verifyCode() → signed in
 * then submit the school documents for automatic verification.
 * The database trigger (supabase/schema.sql → handle_new_user) creates the "profiles" row.
 */
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Image } from 'react-native';
import { supabase } from '../lib/supabase';
import { MemberType, UserProfile, VerificationStatus } from '../types';

export type SignUpInput = {
  email: string;
  password: string;
  memberType: MemberType;
  name: string;
  studentId: string;
  course?: string;
  yearLevel?: string;
  section?: string;
};

type ProfileRow = {
  id: string;
  name: string;
  role: UserProfile['role'];
  member_type: MemberType | null;
  email: string;
  student_id: string | null;
  course: string | null;
  year_level: string | null;
  section: string | null;
  title: string | null;
  department: string | null;
  avatar_url: string | null;
  is_verified: boolean;
  verification_status: VerificationStatus;
  rejection_reason: string | null;
  guide_completed_at?: string | null;
};

const toProfile = (row: ProfileRow): UserProfile => ({
  id: row.id,
  name: row.name,
  role: row.role,
  memberType: row.member_type ?? 'student',
  email: row.email,
  studentId: row.student_id ?? undefined,
  course: row.course ?? undefined,
  yearLevel: row.year_level ?? undefined,
  section: row.section ?? undefined,
  title: row.title ?? undefined,
  department: row.department ?? undefined,
  avatarUrl: row.avatar_url ?? '',
  isVerified: row.is_verified,
  verificationStatus: row.verification_status,
  rejectionReason: row.rejection_reason ?? undefined,
  guideCompletedAt: row.guide_completed_at,
});

/** Turns Supabase's English error messages into something a student understands. */
function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Wrong email or password.';
  if (m.includes('email not confirmed')) return 'Your email is not verified yet.';
  if (m.includes('token has expired') || m.includes('otp')) return 'That code is wrong or has expired. Request a new one.';
  if (m.includes('rate limit') || m.includes('security purposes')) return 'Too many attempts. Wait a minute and try again.';
  if (m.includes('database error saving new user')) return 'Could not create the account. Try again later.';
  if (m.includes('network')) return 'No internet connection.';
  return message;
}

export class AuthError extends Error {
  constructor(message: string, readonly needsVerification = false) {
    super(friendly(message));
  }
}

export async function loadProfile(userId: string): Promise<UserProfile> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
  if (error || !data) throw new AuthError(error?.message ?? 'Profile not found.');
  return toProfile(data as ProfileRow);
}

/** The signed-in user from the saved session, or null. */
export async function restoreSession(): Promise<UserProfile | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  return user ? loadProfile(user.id) : null;
}

export async function signIn(email: string, password: string): Promise<UserProfile> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw new AuthError(error.message, error.message.toLowerCase().includes('email not confirmed'));
  return loadProfile(data.user.id);
}

/**
 * Creates the account. Returns the profile if the user is signed in right away
 * ("Confirm email" turned off in Supabase), or null when a code was emailed.
 */
export async function signUp(input: SignUpInput): Promise<UserProfile | null> {
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: {
      data: {
        member_type: input.memberType,
        name: input.name.trim(),
        student_id: input.studentId.trim(),
        course: input.course?.trim(),
        year_level: input.yearLevel?.trim(),
        section: input.section?.trim(),
      },
    },
  });
  if (error) throw new AuthError(error.message);
  // Supabase hides "email already registered" by returning a user with no identities
  if (data.user && data.user.identities?.length === 0) {
    throw new AuthError('This email is already registered. Log in instead.');
  }
  return data.session && data.user ? loadProfile(data.user.id) : null;
}

export async function verifyCode(email: string, code: string): Promise<UserProfile> {
  const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
  if (error || !data.user) throw new AuthError(error?.message ?? 'Verification failed.');
  return loadProfile(data.user.id);
}

export async function resendCode(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim().toLowerCase() });
  if (error) throw new AuthError(error.message);
}

export type VerificationDoc = 'id' | 'cor';

export type IdentityDocs = { id: string; cor?: string };

export async function prepareIdentityPhoto(uri: string): Promise<string> {
  const { width, height } = await Image.getSize(uri);
  const longest = Math.max(width, height);
  const resize = width >= height ? { width: 1600 } : { height: 1600 };
  const photo = await manipulateAsync(uri, longest > 1600 ? [{ resize }] : [], {
    format: SaveFormat.JPEG, compress: 0.72, base64: true,
  });
  if (!photo.base64) throw new AuthError('Could not read the photo. Retake it and try again.');
  return photo.base64;
}

async function verifyIdentity(body: {
  action: 'check_identity' | 'complete_identity';
  docs: IdentityDocs;
  memberType?: MemberType;
  studentId?: string;
}): Promise<void> {
  const { data, error } = await supabase.functions.invoke('scan-cor', { body });
  if (!error && data?.passed === true) return;
  const details = await error?.context?.json?.().catch(() => null);
  throw new AuthError(details?.error ?? 'Identity check is temporarily unavailable. Try again.');
}

export function checkIdentity(memberType: MemberType, studentId: string, docs: IdentityDocs): Promise<void> {
  return verifyIdentity({ action: 'check_identity', memberType, studentId, docs });
}

export async function submitIdentity(userId: string, docs: IdentityDocs): Promise<UserProfile> {
  await verifyIdentity({ action: 'complete_identity', docs });
  return loadProfile(userId);
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

/** Saves guide completion on the account so it stays completed across devices and reinstalls. */
export async function completeAppGuide(userId: string): Promise<string> {
  const completedAt = new Date().toISOString();
  const { error } = await supabase.from('profiles').update({ guide_completed_at: completedAt }).eq('id', userId);
  if (error) throw new AuthError(error.message);
  return completedAt;
}
