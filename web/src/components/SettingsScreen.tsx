import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const MIN_LIMIT = 15;
const MAX_LIMIT = 240;

type SettingRow = { value_int: number; updated_at: string };

export function SettingsScreen() {
  const [savedLimit, setSavedLimit] = useState<number | null>(null);
  const [limit, setLimit] = useState('45');
  const [updatedAt, setUpdatedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const load = async () => {
      const { data, error: loadError } = await supabase
        .from('app_settings')
        .select('value_int, updated_at')
        .eq('key', 'ride_limit_minutes')
        .single();
      if (loadError) {
        setError(
          loadError.message.includes('app_settings')
            ? 'Run database migration 012_configurable_ride_limit.sql first.'
            : loadError.message,
        );
      } else {
        const row = data as SettingRow;
        setSavedLimit(row.value_int);
        setLimit(String(row.value_int));
        setUpdatedAt(row.updated_at);
      }
      setLoading(false);
    };
    load();
  }, []);

  const numericLimit = Number(limit);
  const valid = Number.isInteger(numericLimit) && numericLimit >= MIN_LIMIT && numericLimit <= MAX_LIMIT;
  const changed = savedLimit !== numericLimit;

  const save = async () => {
    if (!valid || !changed) return;
    setSaving(true);
    setError('');
    setSuccess('');
    const { data, error: saveError } = await supabase.rpc('set_ride_limit', { p_minutes: numericLimit });
    setSaving(false);
    if (saveError) {
      setError(saveError.message);
      return;
    }
    const saved = Number(data);
    setSavedLimit(saved);
    setLimit(String(saved));
    setUpdatedAt(new Date().toISOString());
    setSuccess(`Ride limit updated to ${saved} minutes.`);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 lg:px-6 py-6 space-y-5">
      <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl p-5 lg:p-6 shadow-sm">
        <div className="flex items-start gap-4">
          <span className="w-11 h-11 rounded-xl bg-primary/15 text-primary-light flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined">timer</span>
          </span>
          <div className="min-w-0">
            <h2 className="font-bold text-on-surface">Ride time limit</h2>
            <p className="text-sm text-on-surface-variant mt-1">
              This limit is saved on each new ride. Rides already in progress keep the limit they started with.
            </p>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-on-surface-variant mt-6">Loading…</p>
        ) : (
          <div className="mt-6 space-y-5">
            <div>
              <label htmlFor="ride-limit" className="block text-xs font-bold uppercase tracking-wide text-on-surface-variant mb-2">
                Maximum ride duration
              </label>
              <div className="flex items-center gap-3 max-w-sm">
                <input
                  id="ride-limit"
                  type="number"
                  min={MIN_LIMIT}
                  max={MAX_LIMIT}
                  step={1}
                  value={limit}
                  onChange={(e) => {
                    setLimit(e.target.value);
                    setSuccess('');
                  }}
                  className="w-32 bg-surface-container border border-outline-variant rounded-xl px-4 py-3 text-lg font-bold outline-none focus:border-primary-light"
                />
                <span className="text-sm font-semibold text-on-surface-variant">minutes</span>
              </div>
              <p className={`text-xs mt-2 ${valid ? 'text-on-surface-variant' : 'text-error'}`}>
                Enter a whole number from {MIN_LIMIT} to {MAX_LIMIT} minutes.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {[30, 45, 60, 90].map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => {
                    setLimit(String(minutes));
                    setSuccess('');
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                    numericLimit === minutes
                      ? 'bg-primary text-on-primary border-primary'
                      : 'border-outline-variant hover:bg-surface-container'
                  }`}
                >
                  {minutes} min
                </button>
              ))}
            </div>

            <div className="rounded-xl bg-surface-container-low p-4 flex gap-3">
              <span className="material-symbols-outlined text-primary-light">notifications_active</span>
              <p className="text-xs text-on-surface-variant">
                Riders receive reminders with 10, 5, and 1 minute remaining. Reopening the mobile app restores the ride’s saved limit and reminders.
              </p>
            </div>

            {error && <p role="alert" className="text-sm text-error">{error}</p>}
            {success && <p role="status" className="text-sm text-success font-semibold">{success}</p>}

            <div className="flex items-center justify-between gap-4 border-t border-outline-variant/60 pt-5">
              <p className="text-xs text-on-surface-variant">
                {updatedAt ? `Last updated ${new Date(updatedAt).toLocaleString('en-PH')}` : 'Setting unavailable'}
              </p>
              <button
                onClick={save}
                disabled={!valid || !changed || saving}
                className="px-5 py-2.5 rounded-xl bg-primary text-on-primary text-sm font-bold disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save ride limit'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
