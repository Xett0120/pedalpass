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
import { MaintenanceHistory } from './MaintenanceHistory';
import { RecordMaintenanceDialog } from './RecordMaintenanceDialog';
import { PRIORITY_TONE, STEPS } from './ReportsListScreen';

const SERVICE_INTERVALS = [5, 6, 7, 8, 9, 10];

const STATUS_TONE: Partial<Record<ShownStatus, string>> = {
  inspection: 'bg-tertiary-container text-on-tertiary-container',
  maintenance: 'bg-error-container text-on-error-container',
  locked: 'bg-surface-container text-on-surface-variant',
};

type ServiceUsage = { bike_id: string; rides_since_service: number; ride_interval: number };

const onMaintenanceHold = (bike: BicycleItem) => bike.status === 'inspection' || bike.status === 'maintenance';

async function holdStartedAt(bike: BicycleItem) {
  const { data } = await supabase.from('activity_log')
    .select('created_at')
    .eq('bike_id', bike.id)
    .eq('action', 'bike_status_changed')
    .in('status', ['inspection', 'maintenance'])
    .not('details', 'like', 'inspection%')
    .not('details', 'like', 'maintenance%')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.created_at ?? bike.updatedAt;
}

async function serviceDueSince(cycle: ServiceUsage) {
  const service = await supabase.from('bike_services').select('serviced_at')
    .eq('bike_id', cycle.bike_id)
    .order('serviced_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (service.error) return undefined;

  // The qualifying return is the ride that reached the service interval.
  let rides = supabase.from('rides').select('ended_at')
    .eq('bike_id', cycle.bike_id)
    .in('status', ['Completed', 'Issue Reported'])
    .not('ended_at', 'is', null);
  if (service.data?.serviced_at) rides = rides.gt('ended_at', service.data.serviced_at);
  const index = cycle.ride_interval - 1;
  const { data } = await rides.order('ended_at').order('id').range(index, index).maybeSingle();
  return data?.ended_at;
}

async function load() {
  const [bikes, orders, serviceUsage, interval] = await Promise.all([
    fetchBikes(), fetchWorkOrders(), supabase.rpc('bike_service_usage'),
    supabase.from('app_settings').select('value_int').eq('key', 'maintenance_ride_interval').maybeSingle(),
  ]);
  const usage = (serviceUsage.error ? [] : serviceUsage.data ?? []) as ServiceUsage[];
  const activeIds = new Set(bikes.map((bike) => bike.id));
  const dueBikes = usage.filter((cycle) =>
    activeIds.has(cycle.bike_id) && cycle.ride_interval > 0 && cycle.rides_since_service >= cycle.ride_interval,
  );
  const [holds, dueTimes] = await Promise.all([
    Promise.all(bikes.filter(onMaintenanceHold).map(async (bike) => [bike.id, await holdStartedAt(bike)] as const)),
    Promise.all(dueBikes.map(async (cycle) => [cycle.bike_id, await serviceDueSince(cycle)] as const)),
  ]);

  return {
    bikes,
    orders,
    usage,
    holdTimes: new Map(holds),
    dueTimes: new Map(dueTimes),
    usageError: serviceUsage.error,
    interval: interval.data?.value_int,
  };
}

function formatMaintenanceWait(since: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - since) / 60000));
  if (minutes === 0) return 'Less than a minute';
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return days + 'd ' + (hours % 24) + 'h';
  return hours ? hours + 'h ' + (minutes % 60) + 'm' : minutes + ' min';
}

type Props = {
  onOpenReports: (bikeId: string) => void;
  onBikeHistory: (bikeId: string) => void;
};

export function MaintenanceListScreen({ onOpenReports, onBikeHistory }: Props) {
  const { data, error, reload } = useQuery(load);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [serviceBike, setServiceBike] = React.useState<BicycleItem | null>(null);
  const [serviceFeedback, setServiceFeedback] = React.useState('');
  const [draftInterval, setDraftInterval] = React.useState<number | null>(null);
  const [savingInterval, setSavingInterval] = React.useState(false);
  const [intervalFeedback, setIntervalFeedback] = React.useState('');
  const [intervalError, setIntervalError] = React.useState('');

  if (historyOpen) {
    return <MaintenanceHistory onBack={() => setHistoryOpen(false)} onBikeHistory={onBikeHistory} />;
  }
  if (!data) return <p className="p-6 text-sm text-on-surface-variant">{loadingText(error)}</p>;

  const now = Date.now();
  const open = data.orders.filter((o) => o.status !== 'Resolved');
  const usage = new Map(data.usage.map((row) => [row.bike_id, row]));
  const interval = data.interval ?? data.usage[0]?.ride_interval;
  const canSaveInterval = interval != null && draftInterval != null &&
    SERVICE_INTERVALS.includes(draftInterval) && draftInterval !== interval && !savingInterval;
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
      const cycle = usage.get(b.id);
      const due = !!cycle && cycle.rides_since_service >= cycle.ride_interval;
      const timestamps = [
        ...reports.map((report) => report.createdAt),
        data.holdTimes.get(b.id),
        data.dueTimes.get(b.id),
      ].map((value) => value ? Date.parse(value) : NaN).filter(Number.isFinite);
      const since = timestamps.length ? Math.min(...timestamps) : null;
      return { bike: b, reports, since, cycle, due, score: score.get(b.id)?.score ?? 0 };
    })
    .filter((r) => r.due || onMaintenanceHold(r.bike) || r.reports.length > 0)
    .sort((a, b) => b.score - a.score || (a.since ?? Infinity) - (b.since ?? Infinity));

  const query = search.trim().toLowerCase();
  const shown = rows.filter(({ bike, reports }) =>
    !query || [bike.id, bike.model, ...reports.map((report) => report.issueTitle)]
      .some((value) => value?.toLowerCase().includes(query)),
  );

  const saveServiceInterval = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSaveInterval || draftInterval == null) return;

    setSavingInterval(true);
    setIntervalFeedback('');
    setIntervalError('');
    try {
      const { error } = await supabase.rpc('set_maintenance_ride_interval', { p_rides: draftInterval });
      if (error) {
        setIntervalError(error.message);
        return;
      }
      await reload();
      setDraftInterval(null);
      setIntervalFeedback('Maintenance interval saved at ' + draftInterval + ' rides.');
    } catch {
      setIntervalError('Could not save the maintenance interval. Try again.');
    } finally {
      setSavingInterval(false);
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
        'Waiting since': r.since !== null ? formatTime(new Date(r.since).toISOString()) : '',
      })),
    );

  return (
    <div className="admin-content space-y-5">
      <div className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl flex flex-wrap items-center gap-3 p-4">
        <form className="flex w-full min-w-0 flex-wrap items-center justify-center gap-2 sm:w-auto" onSubmit={saveServiceInterval}>
          <label htmlFor="service-interval" className="w-full text-center text-sm font-semibold sm:w-auto">Routine maintenance due after</label>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <select id="service-interval" value={draftInterval ?? interval ?? ''}
              disabled={savingInterval || interval == null}
              aria-describedby="interval-status interval-error"
              className="maintenance-interval-select h-[42px] min-w-24 rounded-xl border border-outline-variant bg-surface text-sm font-semibold disabled:opacity-60"
              onChange={(event) => {
                setDraftInterval(Number(event.target.value));
                setIntervalError('');
                setIntervalFeedback('');
              }}>
              {interval == null && <option value="">Unavailable</option>}
              {interval != null && !SERVICE_INTERVALS.includes(interval) &&
                <option value={interval} disabled>{interval} rides (current)</option>}
              {SERVICE_INTERVALS.map((rides) => <option key={rides} value={rides}>{rides} rides</option>)}
            </select>
            <button type="submit" disabled={!canSaveInterval}
              className="h-[42px] rounded-xl border border-outline-variant bg-surface px-3 text-sm font-semibold hover:bg-surface-container disabled:opacity-50">
              Save
            </button>
          </div>
        </form>
        <div className="flex w-full min-w-0 flex-nowrap items-center gap-2 sm:ml-auto sm:w-auto">
          <label className="flex h-[42px] min-w-0 flex-1 items-center gap-1.5 sm:w-40 sm:flex-none rounded-xl border border-outline-variant bg-surface px-2.5 text-on-surface-variant">
            <span className="sr-only">Search maintenance bikes by ID, model, or issue</span>
            <span className="material-symbols-outlined shrink-0" aria-hidden="true">search</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder="Search bikes" className="min-w-0 flex-1 rounded bg-transparent text-sm text-on-surface" />
          </label>
          <button type="button" onClick={() => setHistoryOpen(true)} aria-label="Maintenance history"
            className="admin-primary shrink-0 whitespace-nowrap !px-2.5 sm:!px-4">
            <span className="material-symbols-outlined" aria-hidden="true">history</span>
            <span className="sm:hidden">History</span>
            <span className="hidden sm:inline">Maintenance history</span>
          </button>
          <button type="button" onClick={exportCsv} className="h-[42px] shrink-0 whitespace-nowrap rounded-xl px-2.5 sm:px-4 border border-outline-variant/60 bg-surface-container-lowest text-sm font-semibold hover:bg-surface-container flex items-center gap-1.5">
            Export
          </button>
        </div>
        <p id="interval-status" role="status" className="w-full text-xs text-on-surface-variant empty:hidden">
          {savingInterval ? 'Saving maintenance interval...' : intervalFeedback}
        </p>
        <p id="interval-error" role="alert" className="w-full text-xs text-error empty:hidden">{intervalError}</p>
      </div>
      {data.usageError && <p role="status" className="text-sm text-on-surface-variant">Maintenance ride counts are unavailable.</p>}
      {serviceFeedback && <p role="status" className="text-sm font-semibold text-success">{serviceFeedback}</p>}

      {shown.length === 0 ? (
        <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-8 text-center">
          <p className="font-bold">{rows.length ? 'No matching bikes' : 'Every bike is in good shape'}</p>
          <p className="text-sm text-on-surface-variant">
            {rows.length ? 'Try another bike ID, model, or issue.' : 'No bikes currently appear on the maintenance list.'}
          </p>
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
                {shown.map(({ bike, reports, since, cycle, due }) => (
                  <tr key={bike.id} className="border-t border-surface-container align-top">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button onClick={() => onBikeHistory(bike.id)} className="font-mono font-bold text-primary-light hover:underline">
                        {bike.id}
                      </button>
                      {bike.model && <p className="whitespace-normal text-xs text-on-surface-variant">{bike.model}</p>}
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
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {since !== null ? (
                        <>
                          <p className="font-semibold text-on-surface">{formatMaintenanceWait(since, now)}</p>
                          <time className="text-on-surface-variant" dateTime={new Date(since).toISOString()}>
                            {formatTime(new Date(since).toISOString())}
                          </time>
                        </>
                      ) : <span className="text-on-surface-variant">Time unavailable</span>}
                    </td>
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
                        <button onClick={() => { setServiceFeedback(''); setServiceBike(bike); }}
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
      {serviceBike && (
        <RecordMaintenanceDialog
          bikeId={serviceBike.id}
          onCancel={() => setServiceBike(null)}
          onSaved={() => {
            setServiceFeedback('Maintenance recorded for ' + serviceBike.id + '.');
            setServiceBike(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}
