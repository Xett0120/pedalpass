/**
 * Maintenance List — bikes on hold (Under Inspection / Maintenance) or with open reports.
 * The admin contacts maintenance, then marks the reports fixed in List of Reports.
 */
import React from 'react';
import { BicycleItem } from '../types';
import { supabase } from '../lib/supabase';
import { fetchBikes, fetchWorkOrders, formatTime, loadingText, ShownStatus, shownStatus, useQuery } from '../lib/data';
import { downloadCsv, isoDate } from '../lib/csv';
import { maintenancePriority } from '../lib/insights';
import { BIKE_STATUS_LABEL } from './BikeHistoryScreen';
import { PRIORITY_TONE, STEPS, Stat } from './ReportsListScreen';

const STATUS_TONE: Partial<Record<ShownStatus, string>> = {
  inspection: 'bg-tertiary-container text-on-tertiary-container',
  maintenance: 'bg-error-container text-on-error-container',
  locked: 'bg-surface-container text-on-surface-variant',
};

async function load() {
  const [bikes, orders, usage, interval] = await Promise.all([
    fetchBikes(), fetchWorkOrders(), supabase.rpc('bike_service_usage'),
    supabase.from('app_settings').select('value_int').eq('key', 'maintenance_ride_interval').maybeSingle(),
  ]);
  return { bikes, orders, usage: (usage.error ? [] : usage.data ?? []) as {
    bike_id: string; rides_since_service: number; ride_interval: number;
  }[], usageError: usage.error, interval: interval.data?.value_int };
}
type Props = {
  onOpenReports: (bikeId: string) => void;
  onBikeHistory: (bikeId: string) => void;
};

export function MaintenanceListScreen({ onOpenReports, onBikeHistory }: Props) {
  const { data, error, reload } = useQuery(load);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState('');

  if (!data) return <p className="p-6 text-sm text-on-surface-variant">{loadingText(error)}</p>;

  const open = data.orders.filter((o) => o.status !== 'Resolved');
  const usage = new Map(data.usage.map((row) => [row.bike_id, row]));
  const interval = data.interval;
  const score = new Map(
    maintenancePriority(
      data.bikes,
      data.orders.map((o) => ({ id: o.id, bike_id: o.bikeId, priority: o.priority, status: o.status, issue_title: o.issueTitle, created_at: o.createdAt, resolved_at: o.resolvedAt ?? null })),
      [],
    ).map((p) => [p.bikeId, p]),
  );

  const rows = data.bikes
    .map((b) => {
      const reports = open.filter((o) => o.bikeId === b.id).sort((x, y) => x.priority.localeCompare(y.priority));
      const since = reports.length ? Math.min(...reports.map((r) => Date.parse(r.createdAt))) : null;
      const cycle = usage.get(b.id);
      const due = !!cycle && cycle.rides_since_service >= cycle.ride_interval;
      return { bike: b, reports, since, cycle, due, score: score.get(b.id)?.score ?? 0 };
    })
    .filter((r) => r.due || r.bike.status === 'inspection' || r.bike.status === 'maintenance' || r.reports.length > 0)
    .sort((a, b) => b.score - a.score || (a.since ?? Infinity) - (b.since ?? Infinity));

  const onHold = data.bikes.filter((b) => b.status === 'inspection' || b.status === 'maintenance').length;

  const recordService = async (bikeId: string) => {
    const notes = prompt(`What maintenance was completed on ${bikeId}?`, 'Routine maintenance completed');
    if (!notes?.trim()) return;
    if (notes.trim().length > 500) {
      setActionError('Maintenance notes can contain up to 500 characters.');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const { error } = await supabase.rpc('record_bike_service', { p_bike_id: bikeId, p_notes: notes.trim() });
      if (error) setActionError(error.message);
      else reload();
    } finally {
      setBusy(false);
    }
  };

  const makeAvailable = async (bike: BicycleItem) => {
    if (!confirm(`Make ${bike.id} available to riders again?`)) return;
    const { error: err } = await supabase.from('bikes').update({ status: 'available', updated_at: new Date().toISOString() }).eq('id', bike.id);
    if (err) alert(`Could not update ${bike.id}: ${err.message}`);
    reload();
  };

  const exportCsv = () =>
    downloadCsv(
      `pedalpass-maintenance-list-${isoDate(new Date())}.csv`,
      rows.map((r) => ({
        Bike: r.bike.id,
        Status: BIKE_STATUS_LABEL[shownStatus(r.bike)],
        'Open reports': r.reports.length,
        'Rides since maintenance': r.cycle?.rides_since_service ?? '',
        Problems: r.reports.map((o) => `${o.id} (${o.priority}): ${o.issueTitle}`).join(' | '),
        'Waiting since': r.since ? formatTime(new Date(r.since).toISOString()) : '',
      })),
    );

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-6 py-6 space-y-4">
      <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-outline-variant/40">
        <Stat icon="build" tone="text-primary-light" label="Bikes needing maintenance" value={rows.length} />
        <Stat icon="block" tone="text-error" label="Out of service now" value={onHold} note="Under inspection or maintenance" />
        <Stat icon="list_alt" tone="text-tertiary" label="Open reports" value={open.length} />
        <Stat icon="check_circle" tone="text-success" label="Available bikes" value={data.bikes.filter((b) => b.status === 'available').length} />
      </section>

      <div className="flex items-center justify-between">
        <p className="text-sm text-on-surface-variant">Most urgent first. Contact maintenance about these bikes, then mark their reports fixed.</p>
        <button onClick={exportCsv} className="px-4 py-2 rounded-full border border-outline-variant/60 bg-surface-container-lowest text-sm font-semibold hover:bg-surface-container flex items-center gap-1.5">
          Export
        </button>
      </div>
      <div className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl flex flex-wrap items-center gap-3 p-4">
        <label htmlFor="service-interval" className="text-sm font-semibold">Routine maintenance due after</label>
        <select id="service-interval" value={interval ?? ''} disabled={busy || interval === undefined}
          className="rounded border border-outline-variant bg-background px-2 py-1 text-sm"
          onChange={async (event) => {
            setBusy(true);
            setActionError('');
            try {
              const { error } = await supabase.rpc('set_maintenance_ride_interval', { p_rides: Number(event.target.value) });
              if (error) setActionError(error.message);
              else reload();
            } finally {
              setBusy(false);
            }
          }}>
          {interval === undefined && <option value="">Unavailable</option>}
          {[5, 6, 7, 8, 9, 10].map((rides) => <option key={rides} value={rides}>{rides} rides</option>)}
        </select>
      </div>
      {data.usageError && <p role="status" className="text-sm text-on-surface-variant">Maintenance ride counts are unavailable.</p>}
      {actionError && <p role="alert" className="text-sm text-error">{actionError}</p>}

      {rows.length === 0 ? (
        <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-8 text-center">
          <p className="font-bold mt-2">Every bike is in good shape</p>
          <p className="text-sm text-on-surface-variant">No bikes currently appear on the maintenance list.</p>
        </section>
      ) : (
        <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl overflow-x-auto">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-on-surface-variant border-b border-outline-variant/40">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Bike</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-left font-semibold px-4 py-3">What needs fixing</th>
                  <th className="text-left font-semibold px-4 py-3">Waiting since</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ bike, reports, since, cycle, due }) => (
                  <tr key={bike.id} className="border-t border-surface-container align-top">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button onClick={() => onBikeHistory(bike.id)} className="font-mono font-bold text-primary-light hover:underline">
                        {bike.id}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_TONE[shownStatus(bike)] ?? 'bg-success-container text-on-success-container'}`}>
                        {BIKE_STATUS_LABEL[shownStatus(bike)]}
                      </span>
                    </td>
                    <td className="px-4 py-3 min-w-[260px] space-y-1.5">
                      {cycle && <p className={due ? 'font-semibold text-tertiary' : 'text-on-surface-variant'}>
                        {cycle.rides_since_service} / {cycle.ride_interval} rides since maintenance{due && ' · Service due'}
                      </p>}
                      {reports.length === 0 && (bike.status === 'inspection' || bike.status === 'maintenance') && (
                        <p className="text-xs text-on-surface-variant">On hold with no open report — check it, then make it available</p>
                      )}
                      {reports.map((o) => (
                        <div key={o.id} className="text-xs">
                          <span className={`font-bold px-1.5 py-0.5 rounded mr-1.5 ${PRIORITY_TONE[o.priority]}`}>{o.priority}</span>
                          <span className="font-semibold text-on-surface">{o.issueTitle}</span>
                          <span className="text-on-surface-variant"> • {STEPS.find((s) => s.value === o.status)?.label ?? o.status}</span>
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-xs text-on-surface-variant whitespace-nowrap">{since ? formatTime(new Date(since).toISOString()) : '—'}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {reports.length > 0 ? (
                        <button onClick={() => onOpenReports(bike.id)} className="px-3 py-1.5 rounded-full bg-primary text-on-primary text-xs font-semibold">
                          Open reports
                        </button>
                      ) : bike.status === 'inspection' || bike.status === 'maintenance' ? (
                        <button onClick={() => makeAvailable(bike)} className="px-3 py-1.5 rounded-full border border-outline-variant text-xs font-semibold hover:bg-surface-container">
                          Make available
                        </button>
                      ) : null}
                      {cycle && bike.status !== 'in_use' && (
                        <button onClick={() => void recordService(bike.id)} disabled={busy}
                          className="ml-2 rounded-full border border-outline-variant px-3 py-1.5 text-xs font-semibold hover:bg-surface-container disabled:opacity-50">
                          Record completed maintenance
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
