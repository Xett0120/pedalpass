import { formatTime, loadingText, useQuery } from '../lib/data';
import { supabase } from '../lib/supabase';

const alertTitles: Record<string, string> = {
  sos: 'SOS alert',
  late_return: 'Late return',
  low_battery: 'Low battery',
  low_stock: 'Low stock',
};

async function loadNotifications() {
  const { data, error } = await supabase
    .from('alerts')
    .select('id, type, bike_id, message, created_at, resolved')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data;
}

export function NotificationsDropdown() {
  const { data, error, reload } = useQuery(loadNotifications);

  return (
    <section id="admin-notifications" aria-label="Notifications" className="absolute -right-12 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-lg sm:right-0">
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant px-4 py-3">
          <h2 className="font-semibold">Notifications</h2>
          <button type="button" onClick={() => void reload()} className="rounded-lg px-3 py-2 text-sm font-semibold text-primary hover:bg-surface-container">
            Refresh
          </button>
        </div>

        {!data ? (
          <p role={error ? 'alert' : 'status'} className="p-4 text-sm text-on-surface-variant">{loadingText(error)}</p>
        ) : data.length === 0 ? (
          <p className="p-4 text-sm text-on-surface-variant">No notifications yet.</p>
        ) : (
          <ul className="max-h-[min(24rem,60vh)] divide-y divide-outline-variant overflow-y-auto">
            {data.map((alert) => (
              <li key={alert.id} className="flex items-start gap-3 px-4 py-4">
                <span aria-hidden="true" className="material-symbols-outlined rounded-full bg-surface-container p-2 text-on-surface-variant">
                  {alert.type === 'sos' ? 'emergency' : 'notifications'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold capitalize">{alertTitles[alert.type] ?? alert.type.replaceAll('_', ' ')}</h3>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${alert.resolved ? 'bg-surface-container text-on-surface-variant' : 'bg-tertiary-container text-on-tertiary-container'}`}>
                      {alert.resolved ? 'Resolved' : 'Open'}
                    </span>
                  </div>
                  {alert.message && <p className="mt-1 break-words text-sm text-on-surface">{alert.message}</p>}
                  <p className="mt-1 text-xs text-on-surface-variant">
                    {alert.bike_id && <span className="mr-2">Bike {alert.bike_id}</span>}
                    <time dateTime={alert.created_at}>{formatTime(alert.created_at)}</time>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
