import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

type UserRow = {
  id: string;
  name: string;
  email: string;
  member_type: 'student' | 'faculty';
  student_id: string | null;
  course: string | null;
  verification_status: string;
  is_verified: boolean;
  created_at: string;
};

type Suspension = {
  id: number;
  rider_id: string | null;
  school_key: string;
  starts_on: string;
  ends_on: string;
  reason: string;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

type Offense = { id: number; rider_id: string | null; school_key: string; offense_number: number; reason: string; suspension_id: number | null };
type Filter = 'all' | 'approved' | 'pending' | 'suspended';

const campusDate = () => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

const suspensionState = (s: Suspension, today = campusDate()) =>
  s.cancelled_at ? 'lifted' : s.ends_on < today ? 'completed' : s.starts_on > today ? 'scheduled' : 'active';
const schoolKey = (value: string | null) => (value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

const statusStyle: Record<string, string> = {
  approved: 'bg-success-container text-success',
  pending_review: 'bg-tertiary-container text-tertiary',
  rejected: 'bg-error-container text-error',
  needs_documents: 'bg-surface-container-high text-on-surface-variant',
};

const statusText: Record<string, string> = {
  approved: 'Approved',
  pending_review: 'Pending approval',
  rejected: 'Rejected',
  needs_documents: 'Documents needed',
};

const dateLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });

export function UserManagementScreen() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [suspensions, setSuspensions] = useState<Suspension[]>([]);
  const [offenses, setOffenses] = useState<Offense[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [profiles, suspensionRows, offenseRows] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, name, email, member_type, student_id, course, verification_status, is_verified, created_at')
        .eq('role', 'user')
        .order('name'),
      supabase
        .from('rider_suspensions')
        .select('id, rider_id, school_key, starts_on, ends_on, reason, created_at, cancelled_at, cancel_reason')
        .order('created_at', { ascending: false }),
      supabase.from('return_offenses').select('id, rider_id, school_key, offense_number, reason, suspension_id').order('id', { ascending: false }),
    ]);
    const failed = profiles.error ?? suspensionRows.error ?? offenseRows.error;
    if (failed) setError(`${failed.message}. Make sure migration 023_user_management.sql has been applied.`);
    else {
      setUsers((profiles.data ?? []) as UserRow[]);
      setSuspensions((suspensionRows.data ?? []) as Suspension[]);
      setOffenses((offenseRows.data ?? []) as Offense[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const today = campusDate();
  const activeByUser = useMemo(() => {
    const map = new Map<string, Suspension>();
    for (const user of users) {
      const key = schoolKey(user.student_id);
      const active = suspensions.find((row) =>
        suspensionState(row, today) === 'active' && (row.rider_id === user.id || (!!key && row.school_key === key)));
      if (active) map.set(user.id, active);
    }
    return map;
  }, [suspensions, today, users]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((user) => {
      if (filter === 'approved' && user.verification_status !== 'approved') return false;
      if (filter === 'pending' && user.verification_status !== 'pending_review') return false;
      if (filter === 'suspended' && !activeByUser.has(user.id)) return false;
      return !q || [user.name, user.email, user.student_id ?? '', user.course ?? ''].join(' ').toLowerCase().includes(q);
    });
  }, [activeByUser, filter, search, users]);

  const selected = users.find((user) => user.id === selectedId) ?? null;

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-6 py-6 space-y-5">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat icon="group" label="Users" value={users.length} />
        <Stat icon="verified_user" label="Approved" value={users.filter((u) => u.verification_status === 'approved').length} />
        <Stat icon="hourglass_top" label="Pending approval" value={users.filter((u) => u.verification_status === 'pending_review').length} />
        <Stat icon="block" label="Suspended now" value={activeByUser.size} tone={activeByUser.size ? 'text-tertiary' : undefined} />
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-outline-variant/60 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-60">
            <span className="material-symbols-outlined absolute left-3 top-2.5 text-[20px] text-on-surface-variant">search</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email, Student No. or course"
              className="w-full rounded-xl border border-outline-variant bg-surface py-2.5 pl-10 pr-3 text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {(['all', 'approved', 'pending', 'suspended'] as Filter[]).map((value) => (
              <button
                key={value}
                onClick={() => setFilter(value)}
                className={`rounded-full border px-3 py-2 text-xs font-bold capitalize ${filter === value ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant hover:bg-surface-container'}`}
              >
                {value}
              </button>
            ))}
          </div>
          <button onClick={load} disabled={loading} className="rounded-xl border border-outline-variant px-3 py-2 text-sm font-semibold disabled:opacity-50">
            Refresh
          </button>
        </div>

        {error && <p role="alert" className="m-4 rounded-xl bg-error-container px-4 py-3 text-sm text-error">{error}</p>}
        {loading ? (
          <p className="p-10 text-center text-sm text-on-surface-variant">Loading users…</p>
        ) : shown.length === 0 ? (
          <p className="p-10 text-center text-sm text-on-surface-variant">No users match this view.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-container text-xs text-on-surface-variant">
                <tr><th className="px-4 py-3">User</th><th className="px-4 py-3">School details</th><th className="px-4 py-3">Verification</th><th className="px-4 py-3">Borrowing</th><th className="px-4 py-3" /></tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {shown.map((user) => {
                  const active = activeByUser.get(user.id);
                  return (
                    <tr key={user.id} className="hover:bg-surface-container/60">
                      <td className="px-4 py-3"><p className="font-semibold">{user.name}</p><p className="text-xs text-on-surface-variant">{user.email}</p></td>
                      <td className="px-4 py-3"><p className="font-mono text-xs">{user.student_id ?? '—'}</p><p className="text-xs text-on-surface-variant">{user.member_type === 'faculty' ? 'Faculty / staff' : user.course ?? 'Course not set'}</p></td>
                      <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle[user.verification_status] ?? statusStyle.needs_documents}`}>{statusText[user.verification_status] ?? user.verification_status}</span></td>
                      <td className="px-4 py-3">{active ? <span className="font-semibold text-tertiary">Suspended through {dateLabel(active.ends_on)}</span> : <span className="text-success">Allowed</span>}</td>
                      <td className="px-4 py-3 text-right"><button onClick={() => setSelectedId(user.id)} className="rounded-lg border border-outline-variant px-3 py-2 text-xs font-bold hover:bg-surface-container">Manage</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <UserDialog
          user={selected}
          suspensions={suspensions.filter((row) => row.rider_id === selected.id || (!!schoolKey(selected.student_id) && row.school_key === schoolKey(selected.student_id)))}
          offenses={offenses.filter((row) => row.rider_id === selected.id || (!!schoolKey(selected.student_id) && row.school_key === schoolKey(selected.student_id)))}
          onClose={() => setSelectedId(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}

function Stat({ icon, label, value, tone = 'text-on-surface' }: { icon: string; label: string; value: number; tone?: string }) {
  return <div className="rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-4"><span className="material-symbols-outlined text-primary-light">{icon}</span><p className={`mt-2 text-2xl font-bold ${tone}`}>{value}</p><p className="text-xs text-on-surface-variant">{label}</p></div>;
}

function UserDialog({ user, suspensions, offenses, onClose, onChanged }: { user: UserRow; suspensions: Suspension[]; offenses: Offense[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const today = campusDate();
  const offenseCount = Math.max(0, ...offenses.map((row) => row.offense_number));
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [reason, setReason] = useState('');
  const [offenseReason, setOffenseReason] = useState('');
  const [lifting, setLifting] = useState<number | null>(null);
  const [liftReason, setLiftReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const run = async (action: () => PromiseLike<{ error: { message: string } | null }>, success: string) => {
    setBusy(true); setMessage('');
    try {
      const { error } = await action();
      if (error) throw error;
      setMessage(success);
      await onChanged();
    } catch (error) {
      setMessage(error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Action failed.');
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Manage ${user.name}`}>
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <header className="sticky top-0 z-10 bg-surface-container-lowest border-b border-outline-variant p-5 flex items-start gap-3">
          <div className="flex-1"><h2 className="text-lg font-bold">{user.name}</h2><p className="text-xs text-on-surface-variant">{user.email} • {user.student_id ?? 'No school ID'} • {user.course ?? 'No course'}</p></div>
          <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-surface-container" aria-label="Close"><span className="material-symbols-outlined">close</span></button>
        </header>
        <div className="p-5 space-y-5">
          {message && <p role="status" className="rounded-xl bg-surface-container px-4 py-3 text-sm">{message}</p>}

          <section className="rounded-xl border border-outline-variant p-4 space-y-3">
            <h3 className="font-semibold">Suspension history</h3>
            {suspensions.length === 0 ? <p className="text-sm text-on-surface-variant">No suspension history.</p> : suspensions.map((row) => {
              const state = suspensionState(row, today);
              const canLift = (state === 'active' || state === 'scheduled') && !row.cancelled_at;
              return <div key={row.id} className="rounded-xl bg-surface-container p-3 text-sm space-y-2">
                <div className="flex flex-wrap justify-between gap-2"><b>{dateLabel(row.starts_on)} – {dateLabel(row.ends_on)}</b><span className={`text-xs font-bold uppercase ${state === 'active' ? 'text-tertiary' : state === 'lifted' ? 'text-success' : 'text-on-surface-variant'}`}>{state}</span></div>
                <p>{row.reason}</p>
                {row.cancel_reason && <p className="text-xs text-on-surface-variant">Lifted: {row.cancel_reason}</p>}
                {canLift && (lifting === row.id ? <div className="flex gap-2"><input value={liftReason} onChange={(e) => setLiftReason(e.target.value)} placeholder="Reason for lifting" maxLength={500} className="flex-1 rounded-lg border border-outline-variant bg-background px-3 py-2" /><button disabled={busy || !liftReason.trim()} onClick={() => run(() => supabase.rpc('cancel_rider_suspension', { p_suspension_id: row.id, p_reason: liftReason.trim() }), 'Suspension lifted.').then(() => { setLifting(null); setLiftReason(''); })} className="rounded-lg bg-primary px-3 py-2 font-bold text-on-primary disabled:opacity-50">Confirm</button></div> : <button onClick={() => setLifting(row.id)} className="text-xs font-bold text-primary-light">Lift suspension</button>)}
              </div>;
            })}
          </section>

          {user.verification_status === 'approved' && user.student_id ? <div className="grid md:grid-cols-2 gap-4">
            <form className="rounded-xl border border-outline-variant p-4 space-y-3" onSubmit={(event) => { event.preventDefault(); run(() => supabase.rpc('suspend_rider', { p_rider_id: user.id, p_starts_on: start, p_ends_on: end, p_reason: reason.trim() }), 'Custom suspension added.').then(() => setReason('')); }}>
              <h3 className="font-semibold">Custom suspension</h3>
              <div className="grid grid-cols-2 gap-2"><label className="text-xs">Starts<input type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 w-full rounded-lg border border-outline-variant bg-background p-2" /></label><label className="text-xs">Ends<input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 w-full rounded-lg border border-outline-variant bg-background p-2" /></label></div>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} placeholder="Reason for suspension" className="w-full rounded-lg border border-outline-variant bg-background p-2 text-sm" />
              <button disabled={busy || !reason.trim()} className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-on-primary disabled:opacity-50">Suspend rider</button>
            </form>
            <form className="rounded-xl border border-outline-variant p-4 space-y-3" onSubmit={(event) => { event.preventDefault(); run(async () => { const result = await supabase.rpc('record_return_offense', { p_rider_id: user.id, p_reason: offenseReason.trim() }); return { error: result.error }; }, 'Return offense recorded using the current policy.').then(() => setOffenseReason('')); }}>
              <h3 className="font-semibold">Record return offense</h3>
              <p className="text-xs text-on-surface-variant">Current count: {offenseCount}. The first two offenses create policy-based suspensions; the third refers the rider to OSA.</p>
              <textarea value={offenseReason} onChange={(e) => setOffenseReason(e.target.value)} required maxLength={500} placeholder="Bike ID and what staff found" className="w-full rounded-lg border border-outline-variant bg-background p-2 text-sm" />
              <button disabled={busy || !offenseReason.trim()} className="rounded-lg border border-tertiary px-3 py-2 text-sm font-bold text-tertiary disabled:opacity-50">Record offense</button>
            </form>
          </div> : <p className="rounded-xl bg-surface-container p-4 text-sm text-on-surface-variant">Suspensions can be applied after the user is approved and has a school ID.</p>}
        </div>
      </div>
    </div>
  );
}
