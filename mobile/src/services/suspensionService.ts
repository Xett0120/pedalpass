import { createContext } from 'react';
import { supabase } from '../lib/supabase';

export type SuspensionNotice = {
  ends_at: string | null;
  reason: string | null;
  offense_number: number | null;
  offense_reason: string | null;
};
export const SuspensionContext = createContext<SuspensionNotice | null>(null);
export const suspensionTitle = 'Your account is suspended';
export function offenseNoticeTitle(notice: SuspensionNotice): string {
  if (notice.offense_number === 3) return '3rd offense — Report to OSA';
  if (notice.offense_number === 2) return '2nd return offense';
  if (notice.offense_number === 1) return '1st return offense';
  return suspensionTitle;
}

export function suspensionDetails(notice: SuspensionNotice) {
  const referral = notice.offense_number === 3;
  const reason = referral
    ? notice.offense_reason || notice.reason
    : notice.reason || notice.offense_reason;
  if (!notice.ends_at) return { reason, referral, countdown: null, date: null };
  const expiry = Date.parse(notice.ends_at);
  const date = new Date(expiry - 1).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila', year: 'numeric', month: 'long', day: 'numeric',
  });
  const minutes = Math.max(0, Math.ceil((expiry - Date.now()) / 60000));
  const hours = Math.floor(minutes / 60);
  const remaining = hours >= 24
    ? `${Math.floor(hours / 24)}d ${hours % 24}h`
    : hours > 0
      ? `${hours} ${hours === 1 ? 'hour' : 'hours'} ${minutes % 60} min`
      : `${minutes} min`;
  const countdown = minutes ? `${remaining} remaining` : 'Checking whether the suspension has ended';
  return { reason, referral, countdown, date };
}

export async function fetchSuspensionNotice(): Promise<SuspensionNotice | null> {
  const { data, error } = await supabase.rpc('my_return_offense_notice').maybeSingle<SuspensionNotice>();
  if (error) throw error;
  return data;
}
