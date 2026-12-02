import React, { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

/** Staff review the uploaded identity documents and record a decision. */

type Pending = {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  member_type: 'student' | 'faculty';
  student_id: string | null;
  course: string | null;
  year_level: string | null;
  section: string | null;
  department: string | null;
  submitted_at: string;
};


const DOCS = [
  { file: 'selfie.jpg', label: 'Selfie' },
  { file: 'id.jpg', label: 'School ID' },
  { file: 'cor.jpg', label: 'COR' },
] as const;

type ManualChecks = { name: boolean; schoolId: boolean; currentCor: boolean; enrolled: boolean; selfie: boolean };
const EMPTY_CHECKS: ManualChecks = { name: false, schoolId: false, currentCor: false, enrolled: false, selfie: false };
const REJECTION_REASONS = [
  'School ID photo is blurry or unreadable',
  'COR photo is blurry or incomplete',
  'COR is not for the current semester',
  'Student No. does not match the documents',
  'Name does not match the documents',
  'Selfie does not match the school ID',
  'Required document is missing',
];

type Photos = Record<string, string | undefined>; // file name → signed URL

export const VerificationsScreen: React.FC = () => {
  const [pending, setPending] = useState<Pending[]>([]);
  const [photos, setPhotos] = useState<Record<string, Photos>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);


  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manualChecks, setManualChecks] = useState<Record<string, ManualChecks>>({});
  const [activeId, setActiveId] = useState<string | null>(null);

  const [bulkProgress, setBulkProgress] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase
      .from('profiles')
      .select('id, name, email, role, member_type, student_id, course, year_level, section, department, submitted_at')
      .eq('verification_status', 'pending_review')
      .order('submitted_at', { ascending: true });
    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as Pending[];
    setPending(rows);
    setSelected(new Set());
    setManualChecks({});
    setActiveId(null);

    // Short-lived links to the private photos (valid 10 minutes)
    const paths = rows.flatMap((r) => DOCS.map((d) => `${r.id}/${d.file}`));
    const urls: Record<string, Photos> = {};
    if (paths.length) {
      const { data: signed } = await supabase.storage.from('verification').createSignedUrls(paths, 600);
      for (const s of signed ?? []) {
        if (!s.path) continue;
        const [userId, file] = s.path.split('/');
        (urls[userId] ??= {})[file] = s.signedUrl ?? undefined;
      }
    }
    setPhotos(urls);
    setLoading(false);

  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) load();
  }, [load]);

  /** Returns false (and shows the error) if the review was not saved. */
  const review = async (rider: Pending, approve: boolean, reason?: string): Promise<boolean> => {
    setBusyId(rider.id);
    setError('');
    const { error: err } = await supabase.rpc('review_verification', {
      p_user_id: rider.id,
      p_approve: approve,
      p_reason: reason ?? null,
    });
    if (err) {
      setError(`${rider.name}: ${err.message}`);
      setBusyId(null);
      return false;
    }
    // Privacy: the selfie and COR are not needed once reviewed. An approved rider's ID photo is kept so
    // admins can identify who rode a bike (Bike History → View rider); a rejected rider uploads new ones.
    const remove = approve ? DOCS.filter((d) => d.file !== 'id.jpg') : DOCS;
    await supabase.storage.from('verification').remove(remove.map((d) => `${rider.id}/${d.file}`));
    setPending((prev) => prev.filter((p) => p.id !== rider.id));
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(rider.id);
      return next;
    });
    setRejecting(null);
    setBusyId(null);
    return true;
  };

  const checklistFor = (rider: Pending) => manualChecks[rider.id] ?? EMPTY_CHECKS;
  const checklistComplete = (rider: Pending) => {
    const item = checklistFor(rider);
    return rider.member_type === 'faculty' ? item.name && item.schoolId : item.name && item.schoolId && item.currentCor && item.enrolled && item.selfie;
  };
  const toggleManualCheck = (id: string, key: keyof ManualChecks) =>
    setManualChecks((current) => ({ ...current, [id]: { ...(current[id] ?? EMPTY_CHECKS), [key]: !(current[id] ?? EMPTY_CHECKS)[key] } }));
  const checkAllFor = (rider: Pending) => {
    const checks = { name: true, schoolId: true, currentCor: rider.member_type !== 'faculty', enrolled: rider.member_type !== 'faculty', selfie: rider.member_type !== 'faculty' };
    setManualChecks((current) => ({ ...current, [rider.id]: checks }));
  };

  const visibleRiders = pending;

  const focusRider = (id: string) => {
    setActiveId(id);
    requestAnimationFrame(() => document.getElementById(`approval-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };

  const reviewOpenRequest = async (rider: Pending, approve: boolean, reason?: string) => {
    if (await review(rider, approve, reason)) setActiveId((id) => id === rider.id ? null : id);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, button') || zoom || rejecting || busyId) return;
      const active = visibleRiders.find((rider) => rider.id === activeId);
      if (!active) return;
      const index = visibleRiders.findIndex((rider) => rider.id === active.id);
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        focusRider(visibleRiders[Math.min(index + 1, visibleRiders.length - 1)].id);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        focusRider(visibleRiders[Math.max(index - 1, 0)].id);
      } else if (event.key.toLowerCase() === 'a' && checklistComplete(active)) {
        event.preventDefault();
        reviewOpenRequest(active, true);
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        setRejecting({ id: active.id, reason: '' });
        focusRider(active.id);
      } else if (event.key.toLowerCase() === 'z') {
        const url = photos[active.id]?.['id.jpg'];
        if (url) { event.preventDefault(); setZoom(url); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Approve every ticked rider, one after another. Stops at the first error. */
  const reviewSelected = async () => {
    const riders = pending.filter((p) => selected.has(p.id));
    if (riders.some((rider) => !checklistComplete(rider))) {
      setError('Complete the manual document checklist for every selected user before approving.');
      return;
    }
    if (!riders.length || !confirm(`Approve ${riders.length} ${riders.length === 1 ? 'account' : 'accounts'}?`)) return;
    for (const [i, r] of riders.entries()) {
      setBulkProgress(`Approving ${i + 1} of ${riders.length}…`);
      if (!(await review(r, true))) break;
    }
    setBulkProgress('');
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!isSupabaseConfigured) {
    return (
      <div className="p-6 text-sm text-on-surface-variant">
        Identity approvals need the Supabase connection. Fill in <code>web/.env</code> (see <code>.env.example</code>).
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-6 py-6 space-y-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-on-surface-variant">
            Compare the selfie with the school ID photo, and check the COR is for the current semester.
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant font-bold text-xs hover:bg-surface-container disabled:opacity-60"
        >
          <span className="material-symbols-outlined text-[16px]">refresh</span>
          Refresh
        </button>
      </div>

      {error && (
        <p className="text-xs font-bold text-error flex items-center gap-1">
          <span className="material-symbols-outlined text-[16px]">error</span>
          {error}
        </p>
      )}

      {!loading && pending.length > 0 && (
        <BulkBar





          selected={selected.size}
          canApprove={selected.size > 0 && pending.filter((rider) => selected.has(rider.id)).every(checklistComplete)}


          onClear={() => setSelected(new Set())}


          progress={bulkProgress}
          onApprove={reviewSelected}

        />
      )}

      {loading ? (
        <p className="text-on-surface-variant">Loading…</p>
      ) : pending.length === 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant/60 rounded-xl p-8 text-center">
          <span className="material-symbols-outlined text-[36px] text-primary-light">task_alt</span>
          <p className="font-bold mt-2">No one is waiting for approval</p>
        </div>
      ) : (
        visibleRiders.map((rider) => (
          <article
            key={rider.id}
            id={`approval-${rider.id}`}
            className={`bg-surface-container-lowest border rounded-xl p-4 shadow-sm space-y-3 ${selected.has(rider.id) || activeId === rider.id ? 'border-primary-light ring-1 ring-primary-light' : 'border-outline-variant/60'}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <input
                type="checkbox"
                checked={selected.has(rider.id)}
                onChange={(event) => {
                  if (event.target.checked) checkAllFor(rider);
                  toggle(rider.id);
                }}
                className="w-4 h-4 mt-1 rounded text-primary-light"
                aria-label={`Select ${rider.name} and confirm all checklist items`}
                title="Select request and confirm all checklist items"
              />
              <div className="flex-1 min-w-0">
                <p className="font-extrabold">{rider.name}</p>
                <p className="text-xs text-on-surface-variant">{rider.email}</p>
                <p className="text-xs mt-1">
                  <span className="font-bold uppercase text-primary-light">{rider.member_type}</span>
                  {rider.student_id && <> • ID {rider.student_id}</>}
                  {rider.course && <> • {rider.course}</>}
                  {rider.year_level && <> • {rider.year_level}</>}
                  {rider.section && <> • {rider.section}</>}
                  {rider.department && <> • {rider.department}</>}
                </p>
              </div>

              <p className="text-[11px] text-on-surface-variant">
                Submitted {new Date(rider.submitted_at).toLocaleString()}
              </p>
              <button type="button" aria-expanded={activeId === rider.id} aria-controls={`approval-details-${rider.id}`}
                onClick={() => {
                  setRejecting(null);
                  setActiveId((id) => id === rider.id ? null : rider.id);
                }}
                className="rounded-lg border border-outline-variant px-3 py-1.5 text-xs font-semibold hover:bg-surface-container">
                {activeId === rider.id ? 'Close request' : 'View request'}
              </button>
            </div>

            <div id={`approval-details-${rider.id}`} hidden={activeId !== rider.id} className="space-y-3">
            {activeId === rider.id && <>


            {rider.member_type === 'faculty' && (
              <p className="text-xs bg-surface-container rounded-lg px-3 py-2">
                <span className="font-bold">Faculty / staff:</span> ID photo only — check the photo, name and ID number before approving.
              </p>
            )}

            <ReviewChecklist
              rider={rider}
              checks={checklistFor(rider)}
              onToggle={(key) => toggleManualCheck(rider.id, key)}
              onCheckAll={() => checkAllFor(rider)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(rider.member_type === 'faculty' ? DOCS.filter((d) => d.file === 'id.jpg') : DOCS).map((d) => {
                const url = photos[rider.id]?.[d.file];
                return (
                  <figure key={d.file} className="space-y-1">
                    <figcaption className="text-[11px] font-bold text-on-surface-variant">{d.label}</figcaption>
                    {url ? (
                      <button onClick={() => setZoom(url)} className="block w-full" aria-label={`Enlarge ${d.label}`}>
                        <img src={url} alt={d.label} className="w-full h-48 object-cover rounded-lg border border-outline-variant/60 bg-surface-container" />
                      </button>
                    ) : (
                      <div className="w-full h-48 rounded-lg bg-surface-container flex items-center justify-center text-xs text-on-surface-variant">
                        Missing
                      </div>
                    )}
                  </figure>
                );
              })}
            </div>

            {rejecting && rejecting.id === rider.id ? (
              <div className="space-y-2 rounded-xl border border-error/40 bg-error-container/30 p-3">
                <div className="flex flex-wrap gap-1.5">
                  {REJECTION_REASONS.map((reason) => (
                    <button key={reason} onClick={() => setRejecting({ id: rider.id, reason })} className="rounded-full border border-outline-variant bg-surface px-2.5 py-1 text-[10px] font-bold hover:border-error">
                      {reason}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    autoFocus
                    value={rejecting.reason}
                    onChange={(e) => setRejecting({ id: rider.id, reason: e.target.value })}
                    placeholder="Choose a reason above or type one"
                    className="flex-1 h-10 px-3 rounded-lg border border-outline-variant bg-surface text-sm"
                  />
                  <button
                    disabled={busyId === rider.id || !rejecting.reason.trim()}
                    onClick={() => reviewOpenRequest(rider, false, rejecting.reason)}
                    className="h-10 px-4 rounded-lg bg-error text-white font-bold text-xs disabled:opacity-60"
                  >
                    Reject request
                  </button>
                  <button onClick={() => setRejecting(null)} className="h-10 px-4 rounded-lg font-bold text-xs hover:bg-surface-container">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  disabled={busyId === rider.id || !checklistComplete(rider)}
                  onClick={() => reviewOpenRequest(rider, true)}
                  className="flex-1 sm:flex-none h-10 px-5 rounded-lg bg-primary text-on-primary font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
                  title={checklistComplete(rider) ? 'Approve this application (A)' : 'Complete the document checklist first'}
                >
                  <span className="material-symbols-outlined text-[18px]">verified</span>
                  Approve request
                </button>
                <button
                  disabled={busyId === rider.id}
                  onClick={() => setRejecting({ id: rider.id, reason: '' })}
                  className="flex-1 sm:flex-none h-10 px-5 rounded-lg border border-error text-error font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]">block</span>
                  Reject (R)
                </button>
                <span className="hidden sm:flex items-center text-[10px] text-on-surface-variant">←/→ navigate • Z enlarge ID</span>
              </div>
            )}
            </>}
            </div>
          </article>
        ))
      )}

      {zoom && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setZoom(null)}>
          <img src={zoom} alt="Enlarged document" className="max-w-full max-h-full rounded-lg" />
        </div>
      )}
    </div>
  );
};

function ReviewChecklist({ rider, checks, onToggle, onCheckAll }: {
  rider: Pending;
  checks: ManualChecks;
  onToggle: (key: keyof ManualChecks) => void;
  onCheckAll: () => void;
}) {
  const items: { key: keyof ManualChecks; text: string }[] = rider.member_type === 'faculty'
    ? [
        { key: 'name', text: 'Name matches the ID' },
        { key: 'schoolId', text: 'Employee / school ID number matches' },
      ]
    : [
        { key: 'name', text: 'Name matches the ID and COR' },
        { key: 'schoolId', text: 'Student No. matches the ID and COR' },
        { key: 'currentCor', text: 'COR is for the current semester' },
        { key: 'enrolled', text: 'COR shows ENROLLED' },
        { key: 'selfie', text: 'Selfie matches the school ID photo' },
      ];
  const done = items.filter((item) => checks[item.key]).length;
  return (
    <div className={`rounded-xl border p-3 ${done === items.length ? 'border-success/50 bg-success-container/40' : 'border-outline-variant bg-surface-container/40'}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-extrabold flex items-center gap-1"><span className="material-symbols-outlined text-[16px]">fact_check</span>Manual document checklist</p>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-on-surface-variant">{done}/{items.length} checked</span>
          <button type="button" disabled={done === items.length} onClick={onCheckAll}
            className="rounded-lg border border-outline-variant px-2 py-1 text-xs font-semibold hover:bg-surface-container disabled:opacity-50">
            Check all
          </button>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={checks[item.key]}
            onClick={() => onToggle(item.key)}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${checks[item.key] ? 'border-success bg-success-container text-success' : 'border-outline-variant bg-surface hover:border-primary-light'}`}
          >
            <span className="material-symbols-outlined text-[18px]">{checks[item.key] ? 'check_box' : 'check_box_outline_blank'}</span>
            {item.text}
          </button>
        ))}
      </div>
    </div>
  );
}

function BulkBar(p: {
  selected: number;
  canApprove: boolean;
  onClear: () => void;
  progress: string;
  onApprove: () => void;
}) {
  const busy = !!p.progress;
  return (
    <section className="sticky top-16 z-20 bg-surface-container-lowest border border-outline-variant/60 rounded-xl p-3 shadow-sm space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {p.selected > 0 && (
          <button onClick={p.onClear} disabled={busy} className="px-3 py-2 rounded-lg text-xs font-bold hover:bg-surface-container">
            Clear ({p.selected})
          </button>
        )}
        <span className="flex-1" />
        <button
          onClick={p.onApprove}
          disabled={!p.canApprove || busy}
          className="px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-bold disabled:opacity-50 flex items-center gap-1"
        >
          <span className="material-symbols-outlined text-[16px]">verified</span>
          Approve selected ({p.selected})
        </button>

      </div>
      {p.progress && <p className="text-xs font-bold text-primary-light">{p.progress}</p>}
    </section>
  );
}
