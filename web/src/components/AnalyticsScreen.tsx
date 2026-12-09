/** Analytics overview and ride patterns from PedalPass records. */
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchBikes, shownStatus } from '../lib/data';
import { isoDate } from '../lib/csv';
import { hourLabel, RideRec, ridesByHour } from '../lib/insights';
import { BarList, change, ColumnChart, TrendChart } from './charts';

const DAY = 86400000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

type Range = 7 | 30 | 90;
type Group = 'day' | 'week' | 'month';

/** This period and the one right before it (same length), for every comparison. */
async function load(days: Range) {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));
  const prevSince = since.getTime() - days * DAY;
  const from = new Date(prevSince).toISOString();
  const [bikes, rides, recent] = await Promise.all([
    fetchBikes(),
    supabase.from('rides').select('bike_id, started_at, ended_at, duration_min, status').gte('started_at', from).order('started_at').limit(20000),
    supabase.from('work_orders').select('id', { count: 'exact', head: true }).gte('created_at', since.toISOString()),
  ]);
  for (const r of [rides, recent]) if (r.error) throw r.error;
  const s = since.getTime();
  const allRides = rides.data as RideRec[];
  return {
    since: s,
    prevSince,
    bikes,
    rides: allRides.filter((r) => Date.parse(r.started_at) >= s),
    prevRides: allRides.filter((r) => Date.parse(r.started_at) < s),
    recentOrdersCount: recent.count ?? 0,
  };
}

/** Start of the day / Monday-week / month that `t` falls in. */
function bucketStart(t: number, group: Group): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  if (group === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (group === 'month') d.setDate(1);
  return d.getTime();
}

function bucketLabel(t: number, group: Group) {
  const d = new Date(t);
  if (group === 'month') return d.toLocaleDateString('en-PH', { month: 'short', year: '2-digit' });
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

export function AnalyticsScreen({ onOpenBike }: { onOpenBike: (bikeId: string) => void }) {
  const [days, setDays] = useState<Range>(30);
  const [group, setGroup] = useState<Group>('day');
  const [data, setData] = useState<Awaited<ReturnType<typeof load>> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    load(days)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [days]);

  useEffect(() => {
    if (days === 7 && group !== 'day') setGroup('day');
    if (days === 90 && group === 'day') setGroup('week');
  }, [days, group]);

  const view = useMemo(() => {
    if (!data) return null;
    const shift = days * DAY; // moves a previous-period time onto the matching point of this period

    // Rides per day/week/month, with the previous period lined up underneath
    const buckets = new Map<number, { rides: number; minutes: number; prev: number }>();
    for (let t = bucketStart(data.since, group); t <= Date.now(); ) {
      buckets.set(t, { rides: 0, minutes: 0, prev: 0 });
      const d = new Date(t);
      if (group === 'day') d.setDate(d.getDate() + 1);
      else if (group === 'week') d.setDate(d.getDate() + 7);
      else d.setMonth(d.getMonth() + 1);
      t = d.getTime();
    }
    for (const r of data.rides) {
      const b = buckets.get(bucketStart(Date.parse(r.started_at), group));
      if (b) {
        b.rides++;
        b.minutes += r.duration_min ?? 0;
      }
    }
    for (const r of data.prevRides) {
      const b = buckets.get(bucketStart(Date.parse(r.started_at) + shift, group));
      if (b) b.prev++;
    }
    const trend = [...buckets.entries()].map(([t, v]) => ({ t, label: bucketLabel(t, group), ...v }));

    const byWeekday = Array<number>(7).fill(0);
    for (const r of data.rides) byWeekday[(new Date(r.started_at).getDay() + 6) % 7]++;

    const usage = new Map<string, { rides: number; minutes: number }>();
    for (const r of data.rides) {
      const u = usage.get(r.bike_id) ?? { rides: 0, minutes: 0 };
      u.rides++;
      u.minutes += r.duration_min ?? 0;
      usage.set(r.bike_id, u);
    }

    return {
      trend,
      totalChange: change(data.rides.length, data.prevRides.length),
      byHour: ridesByHour(data.rides),
      byWeekday,
      mostUsed: [...usage.entries()].sort((a, b) => b[1].rides - a[1].rides).slice(0, 8),
    };
  }, [data, group, days]);

  const pill = (on: boolean) => `px-3 py-1.5 rounded-lg text-xs font-bold ${on ? 'bg-surface-container-lowest text-primary-light shadow-sm' : 'text-on-surface-variant'}`;
  const groupWord = group === 'day' ? 'day' : group === 'week' ? 'week' : 'month';

  return (
    <div className="analytics-report w-full min-w-0 px-4 lg:px-8 py-6 space-y-5">
      {/* Filters — one row above every chart */}
      <section className="analytics-controls bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-surface-container p-1">
          {([7, 30, 90] as const).map((d) => (
            <button key={d} onClick={() => setDays(d)} className={pill(days === d)}>
              Last {d} days
            </button>
          ))}
        </div>
        <div className="flex rounded-xl bg-surface-container p-1">
          {(['day', 'week', 'month'] as const).map((g) => (
            <button
              key={g}
              onClick={() => setGroup(g)}
              disabled={(days === 7 && g !== 'day') || (days === 90 && g === 'day')}
              className={`${pill(group === g)} disabled:opacity-40`}
            >
              {g === 'day' ? 'Daily' : g === 'week' ? 'Weekly' : 'Monthly'}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <button onClick={() => window.print()} disabled={!view} className="px-3 py-2 rounded-xl border border-outline-variant text-xs font-bold hover:bg-surface-container flex items-center gap-1 disabled:opacity-50">
          Export PDF
        </button>
      </section>

      {!data || !view ? (
        <p className="text-sm text-on-surface-variant">{error ? `Could not load: ${error}` : 'Loading…'}</p>
      ) : (
        <>
          <header className="analytics-print-only">
            <h1>PedalPass analytics</h1>
            <p>{isoDate(new Date(data.since))} to {isoDate(new Date())} ? {groupWord === 'day' ? 'Daily' : groupWord === 'week' ? 'Weekly' : 'Monthly'} view</p>
          </header>
          <section aria-label="Analytics overview" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { label: 'Rides started', value: data.rides.length, note: `Last ${days} days` },
              { label: 'Bikes available', value: data.bikes.filter((bike) => shownStatus(bike) === 'available').length, note: `Of ${data.bikes.length} bikes` },
              { label: 'Issues reported', value: data.recentOrdersCount, note: `Last ${days} days` },
            ].map(({ label, value, note }) => (
              <div key={label} className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-4">
                <p className="text-sm text-on-surface-variant">{label}</p>
                <p className="text-2xl font-bold mt-1">{value}</p>
                <p className="text-xs text-on-surface-variant mt-1">{note}</p>
              </div>
            ))}
          </section>

          {/* Usage over time */}
          <Panel
            title={`Rides per ${groupWord}`}
            note={`${data.rides.length} rides in the last ${days} days`}
            badge={view.totalChange ? {
              text: `${view.totalChange.text} vs the ${days} days before`,
              good: view.totalChange.up,
            } : undefined}
          >
            <TrendChart
              points={view.trend.map((b) => ({
                key: String(b.t),
                label: b.label,
                tip: group === 'week' ? `Week of ${b.label}` : b.label,
                value: b.rides,
                prev: b.prev,
              }))}
              everyNth={Math.max(1, Math.ceil(view.trend.length / 7))}
              currentLabel={`Last ${days} days`}
              prevLabel={`${days} days before`}
            />
          </Panel>

          <ReportSection title="Ride patterns and bike usage">
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-5">
            <Panel title="Rides by hour of day" note="When rides start — schedule repairs and lock charging in the quiet hours">
              <ColumnChart
                items={view.byHour.slice(6, 22).map((n, i) => ({ key: String(i + 6), label: hourLabel(i + 6).replace(' ', ''), tip: hourLabel(i + 6), value: n }))}
                everyNth={2}
              />
            </Panel>
            <Panel title="Rides by day of week" note={`Which days are busiest (last ${days} days)`}>
              <ColumnChart items={view.byWeekday.map((n, i) => ({ key: WEEKDAYS[i], label: WEEKDAYS[i], tip: WEEKDAYS[i], value: n }))} />
            </Panel>
            <Panel title="Most used bikes" note="Rides and riding time — rotate heavily used bikes for check-ups">
              <BarList
                items={view.mostUsed.map(([id, u]) => ({ id, value: u.rides, valueText: `${u.rides} rides • ${(u.minutes / 60).toFixed(1)} h` }))}
                onOpen={onOpenBike}
                empty="No rides in this period."
              />
            </Panel>
          </div>
          </ReportSection>

          <section className="analytics-print-only">
            <h2>Ride totals by {groupWord}</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">{group === 'day' ? 'Date' : group === 'week' ? 'Week of' : 'Month starting'}</th>
                  <th scope="col">Rides</th>
                  <th scope="col">Ride minutes</th>
                  <th scope="col">Rides in previous period</th>
                </tr>
              </thead>
              <tbody>
                {view.trend.map((bucket) => (
                  <tr key={bucket.t}>
                    <td>{isoDate(new Date(bucket.t))}</td>
                    <td>{bucket.rides}</td>
                    <td>{bucket.minutes}</td>
                    <td>{bucket.prev}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

function ReportSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pt-4">
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Panel({
  title,
  note,
  badge,
  children,
}: {
  title: string;
  note?: string;
  badge?: { text: string; good: boolean };
  children: React.ReactNode;
}) {
  return (
    <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h3 className="text-base font-semibold">{title}</h3>
          {note && <p className="text-xs text-on-surface-variant mt-0.5">{note}</p>}
        </div>
        {badge && (
          <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg ${badge.good ? 'bg-success-container text-success' : 'bg-error-container text-error'}`}>
            {badge.text}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}
