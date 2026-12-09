import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { formatTime, loadingText, useQuery } from '../lib/data';

const PAGE_SIZE = 25;
type HistoryKind = 'services' | 'repairs';
type HistoryEntry = {
  id: string | number;
  bikeId: string;
  date: string | null;
  title: string;
  notes?: string | null;
  fixedBy?: string | null;
};

async function loadHistory(kind: HistoryKind, page: number): Promise<HistoryEntry[]> {
  const start = page * PAGE_SIZE;
  const end = start + PAGE_SIZE; // Fetch one extra row to check whether an older page exists.

  if (kind === 'services') {
    const { data, error } = await supabase.from('bike_services')
      .select('id, bike_id, serviced_at, notes')
      .order('serviced_at', { ascending: false })
      .order('id', { ascending: false })
      .range(start, end);
    if (error) throw error;
    return data.map((row) => ({
      id: row.id, bikeId: row.bike_id, date: row.serviced_at, title: 'Routine maintenance', notes: row.notes,
    }));
  }

  const { data, error } = await supabase.from('work_orders')
    .select('id, bike_id, resolved_at, issue_title, resolution_notes, assigned_tech')
    .eq('status', 'Resolved')
    .order('resolved_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .range(start, end);
  if (error) throw error;
  return data.map((row) => ({
    id: row.id, bikeId: row.bike_id, date: row.resolved_at, title: row.issue_title,
    notes: row.resolution_notes, fixedBy: row.assigned_tech,
  }));
}

type Props = {
  onBack: () => void;
  onBikeHistory: (bikeId: string) => void;
};

export function MaintenanceHistory({ onBack, onBikeHistory }: Props) {
  const [kind, setKind] = useState<HistoryKind>('services');
  const [page, setPage] = useState(0);

  return (
    <section className="admin-content space-y-5" aria-labelledby="maintenance-history-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="admin-heading" id="maintenance-history-title">
          <span className="material-symbols-outlined admin-icon" aria-hidden="true">history</span>
          Maintenance history
        </h2>
        <button type="button" onClick={onBack} className="rounded-xl border border-outline-variant px-4 py-2 text-sm font-semibold hover:bg-surface-container">
          Back to maintenance
        </button>
      </div>
      <div className="admin-panel space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Maintenance history type">
          {(['services', 'repairs'] as const).map((item) => (
            <button key={item} type="button" aria-pressed={kind === item}
              onClick={() => { setKind(item); setPage(0); }}
              className={kind === item ? 'admin-primary' : 'rounded-xl border border-outline-variant px-4 py-2 text-sm font-semibold hover:bg-surface-container'}>
              {item === 'services' ? 'Routine services' : 'Fixed reports'}
            </button>
          ))}
        </div>
        <HistoryEntries key={kind + '-' + page} kind={kind} page={page} onPage={setPage} onBikeHistory={onBikeHistory} />
      </div>
    </section>
  );
}

function HistoryEntries({ kind, page, onPage, onBikeHistory }: {
  kind: HistoryKind;
  page: number;
  onPage: (page: number) => void;
  onBikeHistory: (bikeId: string) => void;
}) {
  const { data, error, reload } = useQuery(() => loadHistory(kind, page));

  return (
    <>
      {!data && error && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p role="alert" className="text-error">{loadingText(error)}</p>
          <button type="button" onClick={() => void reload()} className="font-semibold text-primary-light hover:underline">Retry</button>
        </div>
      )}
      {!data && !error && <p role="status" className="text-sm text-on-surface-variant">Loading maintenance history…</p>}
      {data?.length === 0 && <p className="text-sm text-on-surface-variant">No {kind === 'services' ? 'completed services' : 'fixed reports'} {page === 0 ? 'recorded yet' : 'on this page'}.</p>}
      {data && data.length > 0 && (
        <ul className="divide-y divide-outline-variant/60">
          {data.slice(0, PAGE_SIZE).map((entry) => (
            <li key={entry.id} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <button type="button" onClick={() => onBikeHistory(entry.bikeId)} className="font-mono font-bold text-primary-light hover:underline">
                  {entry.bikeId}
                </button>
                <span className="text-xs text-on-surface-variant">
                  {entry.date ? <time dateTime={entry.date}>{formatTime(entry.date)}</time> : 'Completion date unavailable'}
                </span>
              </div>
              <p className="font-semibold">{entry.title}</p>
              {entry.notes && <p className="break-words text-on-surface-variant">{entry.notes}</p>}
              {entry.fixedBy && <p className="text-xs text-on-surface-variant">Fixed by {entry.fixedBy}</p>}
            </li>
          ))}
        </ul>
      )}
      {(page > 0 || (data?.length ?? 0) > PAGE_SIZE) && (
        <nav aria-label="Maintenance history pages" className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}
            className="rounded-xl border border-outline-variant px-3 py-2 font-semibold disabled:opacity-50">Newer records</button>
          <span>Page {page + 1}</span>
          <button type="button" disabled={(data?.length ?? 0) <= PAGE_SIZE} onClick={() => onPage(page + 1)}
            className="rounded-xl border border-outline-variant px-3 py-2 font-semibold disabled:opacity-50">Older records</button>
        </nav>
      )}
    </>
  );
}
