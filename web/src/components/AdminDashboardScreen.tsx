/**
 * Dashboard — the admin home page: rides and ready bikes with trends, most used bikes,
 * a rides-per-day line chart, riders (students vs faculty/staff) and bike availability by model.
 */
import React, { useMemo } from 'react';
import { Donut, TrendChart } from './charts';
import { ScreenType } from '../types';
import { StaffProfile } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { fetchBikes, isReady, loadingText, useQuery } from '../lib/data';

interface AdminDashboardScreenProps {
  profile: StaffProfile;
  onNavigate: (screen: ScreenType) => void;
}

const DAY = 86400000;

async function load() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 59); // this 30 days + the 30 before, for the comparison
  const [bikes, profiles, rides] = await Promise.all([
    fetchBikes(),
    supabase.from('profiles').select('role, member_type, verification_status'),
    supabase.from('rides').select('bike_id, started_at').gte('started_at', start.toISOString()).limit(50000),
  ]);
  for (const r of [profiles, rides]) if (r.error) throw r.error;
  return {
    bikes,
    riders: profiles.data!.filter((p) => p.role === 'user'),
    rides: rides.data!.map((r) => ({ bikeId: r.bike_id as string, t: Date.parse(r.started_at) })),
  };
}

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = (props) => {
  const { data, error } = useQuery(load);
  if (!data) return <p className="px-4 lg:px-8 py-6 text-sm text-on-surface-variant">{loadingText(error)}</p>;
  return <Dashboard data={data} {...props} />;
};

function Dashboard({
  data,
  onNavigate,
}: AdminDashboardScreenProps & { data: Awaited<ReturnType<typeof load>> }) {
  const today = new Date().setHours(0, 0, 0, 0);
  const from30 = today - 29 * DAY;
  const from60 = today - 59 * DAY;

  const v = useMemo(() => {
    const last30 = data.rides.filter((r) => r.t >= from30);
    const prev30 = data.rides.filter((r) => r.t >= from60 && r.t < from30);
    const perDay = Array.from({ length: 30 }, (_, i) => {
      const start = from30 + i * DAY;
      return { t: start, n: last30.filter((r) => r.t >= start && r.t < start + DAY).length };
    });
    return {
      rides30: last30.length,
      change: prev30.length ? ((last30.length - prev30.length) / prev30.length) * 100 : null,
      today: last30.filter((r) => r.t >= today).length,
      perDay,
    };
  }, [data, from30, from60, today]);

  const { bikes, riders } = data;
  const ready = bikes.filter(isReady).length;
  const byModel = new Map<string, { label: string; ready: number; total: number }>();
  for (const bike of bikes) {
    const model = bike.model?.trim() ?? '';
    const key = model.toLowerCase();
    const counts = byModel.get(key) ?? { label: model || 'Unspecified model', ready: 0, total: 0 };
    counts.total++;
    if (isReady(bike)) counts.ready++;
    byModel.set(key, counts);
  }
  const models = [...byModel].sort((left, right) => left[1].label.localeCompare(right[1].label));
  const inUse = bikes.filter((b) => b.status === 'in_use').length;
  const inspection = bikes.filter((b) => b.status === 'inspection').length;
  const maintenance = bikes.filter((b) => b.status === 'maintenance').length;
  const students = riders.filter((p) => p.member_type !== 'faculty').length;
  const faculty = riders.length - students;
  const verified = riders.filter((p) => p.verification_status === 'approved').length;

  return (
    <div className="admin-content grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-5">
      {/* Rides */}
      <Card className="xl:col-span-6" icon="route" title="Rides (30 days)" link={{ label: 'View analytics', onClick: () => onNavigate('analytics') }}>
        <p className="text-4xl font-bold tracking-tight">{v.rides30.toLocaleString()}</p>
        <p className="text-sm mt-2 text-on-surface-variant">
          {v.change !== null && (
            <span className={`font-semibold mr-1.5 ${v.change >= 0 ? 'text-success' : 'text-error'}`}>
              {v.change >= 0 ? '+' : '−'}
              {Math.abs(v.change).toFixed(1)}%
            </span>
          )}
          +{v.today} today
        </p>
      </Card>

      {/* Ready bikes */}
      <Card className="xl:col-span-6" icon="pedal_bike" title="Bikes ready to ride" link={{ label: 'View bikes', onClick: () => onNavigate('bikes') }}>
        <p className="text-4xl font-bold tracking-tight">
          {ready}
          <span className="text-xl text-on-surface-variant font-medium"> / {bikes.length}</span>
        </p>
        <p className="text-sm mt-2 text-on-surface-variant">
          <span className="font-semibold text-primary-light mr-1.5">{inUse} out now</span>
          {inspection + maintenance} unavailable
        </p>
      </Card>


      {/* Rides per day */}
      <Card className="md:col-span-2 xl:col-span-12" icon="show_chart" title="Rides per day" badge="Last 30 days">
        <TrendChart
          points={v.perDay.map((p) => {
            const label = new Date(p.t).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
            return { key: String(p.t), label, tip: label, value: p.n };
          })}
          everyNth={6}
        />
      </Card>

      {/* Riders */}
      <Card className="xl:col-span-8" icon="group" title="Riders" link={{ label: 'User Management', onClick: () => onNavigate('users') }}>
        <p className="text-xs text-on-surface-variant -mt-2 mb-4">{riders.length} registered riders</p>
        <div className="flex items-center gap-6">
          <div className="flex-1 space-y-4">
            <HBar label="Students" value={students} max={Math.max(students, faculty, 1)} color="bg-secondary" />
            <HBar label="Faculty / staff" value={faculty} max={Math.max(students, faculty, 1)} color="bg-primary-light" />
          </div>
          <div className="rounded-2xl bg-surface-container p-3 text-center">
            <Donut parts={[{ value: verified, color: 'var(--color-primary-light)', label: 'Verified' }, { value: riders.length - verified, color: 'var(--color-surface-container-highest)', label: 'Not yet' }]} center={`${riders.length ? Math.round((verified / riders.length) * 100) : 0}%`} caption="verified" size={92} />
          </div>
        </div>
      </Card>

      <Card className="xl:col-span-4" icon="directions_bike" title="Available bikes by model" link={{ label: 'View bikes', onClick: () => onNavigate('bikes') }}>
        {models.length ? (
          <dl className="divide-y divide-outline-variant/60 text-sm">
            {models.map(([key, model]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-2">
                <dt className="min-w-0 break-words font-semibold">{model.label}</dt>
                <dd className="shrink-0 whitespace-nowrap text-on-surface-variant tabular-nums">
                  <strong className={model.ready ? 'text-success' : 'text-on-surface'}>{model.ready}</strong> of {model.total} available
                </dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-sm text-on-surface-variant">No bikes in the fleet.</p>}
      </Card>
    </div>
  );
}

function Card({
  className = '',
  icon,
  title,
  badge,
  link,
  children,
}: {
  className?: string;
  icon: string;
  title: string;
  badge?: string;
  link?: { label: string; onClick: () => void };
  children: React.ReactNode;
}) {
  return (
    <section className={`admin-panel flex flex-col min-w-0 ${className}`}>
      <div className="flex items-center gap-2.5 mb-4">
        <Icon name={icon} /><h3 className="text-base font-semibold">{title}</h3>
        {badge && <span className="ml-auto text-xs px-2.5 py-1 rounded-lg bg-surface-container text-on-surface-variant">{badge}</span>}
      </div>
      <div className="flex-1">{children}</div>
      {link && (
        <button onClick={link.onClick} className="mt-4 pt-3 border-t border-outline-variant/60 flex items-center gap-1 text-sm text-on-surface-variant hover:text-on-surface self-stretch">
          {link.label}
        </button>
      )}
    </section>
  );
}

function HBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="grid grid-cols-[110px_1fr_40px] items-center gap-3 text-sm">
      <span className="text-on-surface-variant">{label}</span>
      <div className="h-3 rounded-full bg-surface-container overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${(value / max) * 100}%` }} />
      </div>
      <span className="text-right font-semibold">{value}</span>
    </div>
  );
}

function Icon({ name }: { name: string }) {
  return <span className="material-symbols-outlined admin-icon" aria-hidden="true">{name}</span>;
}
