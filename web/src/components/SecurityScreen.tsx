import React from 'react';
import { ScreenType } from '../types';
import { StaffProfile } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { loadingText, useQuery } from '../lib/data';

interface SecurityScreenProps {
  profile: StaffProfile;
  onNavigate: (screen: ScreenType) => void;
}

const OVERDUE_MIN = 45; // standard campus transit limit

type ActiveRide = {
  id: string;
  bike_id: string;
  started_at: string;
  profiles: { name: string; student_id: string | null; course: string | null; section: string | null } | null;
};

async function load() {
  const [rides, alerts, maintenance, tickets] = await Promise.all([
    supabase
      .from('rides')
      .select('id, bike_id, started_at, profiles(name, student_id, course, section)')
      .eq('status', 'active')
      .order('started_at'),
    supabase.from('alerts').select('id', { count: 'exact', head: true }).eq('resolved', false),
    supabase.from('bikes').select('id', { count: 'exact', head: true }).in('status', ['maintenance', 'inspection']),
    supabase.from('work_orders').select('id', { count: 'exact', head: true }).neq('status', 'Resolved'),
  ]);
  for (const r of [rides, alerts, maintenance, tickets]) if (r.error) throw r.error;
  return {
    rides: rides.data as unknown as ActiveRide[],
    openAlerts: alerts.count ?? 0,
    maintenance: maintenance.count ?? 0,
    tickets: tickets.count ?? 0,
  };
}

const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));

export const SecurityScreen: React.FC<SecurityScreenProps> = ({ profile, onNavigate }) => {
  const { data, error } = useQuery(load);

  const overdue = data?.rides.filter((r) => minutesSince(r.started_at) > OVERDUE_MIN) ?? [];

  return (
    <div className="text-on-surface antialiased flex flex-col items-center font-body-md text-sm">
      <div className="w-full max-w-[640px] flex flex-col relative">

        <main className="flex-1 px-4 md:px-6 py-4 space-y-4">
          {!data ? (
            <p className="text-xs text-on-surface-variant">{loadingText(error)}</p>
          ) : (
            <>
              <section className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                <Stat label="Active Rides" value={data.rides.length} icon="pedal_bike" note="Across Campus" />
                <Stat
                  label={`Overdue (>${OVERDUE_MIN}m)`}
                  value={data.rides.length ? overdue.length : 0}
                  icon="timer_off"
                  tone="text-error"
                  note={overdue[0]?.bike_id ?? 'None'}
                />
                <Stat label="Open Alerts" value={data.openAlerts} icon="notifications_active" tone="text-error" note="SOS & alarms" />
                <Stat label="In Maintenance" value={data.maintenance} icon="build" tone="text-tertiary" note={`${data.tickets} open tickets`} />
              </section>

              {/* Riders on the road */}
              <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-surface-container pb-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-on-surface">Riders Out Now</h3>
                  </div>
                  <span className="text-[10px] bg-primary-light/10 text-primary-light font-bold px-2 py-0.5 rounded-full">
                    {data.rides.length} active
                  </span>
                </div>
                {data.rides.length === 0 && <p className="text-xs text-on-surface-variant">No bikes are out right now.</p>}
                {data.rides.map((r) => {
                  const mins = minutesSince(r.started_at);
                  const late = mins > OVERDUE_MIN;
                  return (
                    <div key={r.id} className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-on-surface">{r.profiles?.name ?? 'Unknown rider'}</h4>
                          {r.profiles?.student_id && (
                            <span className="text-[10px] bg-primary-fixed text-on-primary-fixed px-1.5 rounded font-mono font-bold">
                              {r.profiles.student_id}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-on-surface-variant">
                          {[r.profiles?.course, r.profiles?.section].filter(Boolean).join(' • ')}
                        </p>
                        <p className={`text-[11px] font-semibold mt-0.5 ${late ? 'text-error' : 'text-primary-light'}`}>
                          Unit: {r.bike_id} • Elapsed: {mins} mins{late && ' (overdue)'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
};

function Stat({ label, value, icon, note, tone = 'text-on-surface' }: { label: string; value: number; icon: string; note: string; tone?: string }) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-3">
      <div className="flex items-center justify-between text-on-surface-variant mb-1">
        <span className="text-[11px] font-semibold">{label}</span>
      </div>
      <div className={`text-2xl font-extrabold ${tone}`}>{value}</div>
      <div className="text-[10px] text-on-surface-variant mt-0.5">{note}</div>
    </div>
  );
}
