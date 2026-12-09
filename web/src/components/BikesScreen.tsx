/**
 * Bikes — the whole fleet in one table: bike and lock ID, status and lock state,
 * with a History button per bike (BikeHistoryScreen) and "Add bike", which saves the bike and shows its
 * new QR code to print.
 * Lock state comes from the ride status until the smart locks report it themselves: a bike out on a
 * ride is unlocked, every other bike remains locked.
 */
import React, { useEffect, useState } from 'react';
import { BicycleItem } from '../types';
import { supabase } from '../lib/supabase';
import { fetchBikes, loadingText, ShownStatus, shownStatus, useQuery } from '../lib/data';
import { BIKE_STATUS_LABEL } from './BikeHistoryScreen';
import { BikeQr, printCodes, toImage } from './QrCodesScreen';

const STATION = 'Elida Covered Court'; // the only station
/** The mobile app's scanner reads bike codes in this form (mobile/src/services/lockService.ts). */
const CODE = /^BP-\d{3}$/;

const STATUS_PILL: Record<ShownStatus, string> = {
  available: 'bg-success-container text-success',
  in_use: 'bg-primary-light/15 text-primary-light',
  inspection: 'bg-tertiary-container text-tertiary',
  maintenance: 'bg-error-container text-error',
  locked: 'bg-surface-container-high text-on-surface-variant',
};

const STATUS_SHORT: Record<ShownStatus, string> = {
  ...BIKE_STATUS_LABEL,
  inspection: 'Inspection',
  maintenance: 'Maintenance',
};

export function BikesScreen({ onHistory }: { onHistory: (bikeId: string) => void }) {
  const { data: bikes, error, reload } = useQuery(fetchBikes);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<BicycleItem | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ShownStatus | ''>('');
  const [selectedModel, setSelectedModel] = useState('');

  if (!bikes) return <p className="px-4 lg:px-8 py-6 text-sm text-on-surface-variant">{loadingText(error)}</p>;

  const models = new Map<string, string>();
  for (const bike of bikes) {
    const label = bike.model.trim();
    const key = label.toLowerCase();
    if (label && !models.has(key)) models.set(key, label);
  }
  const modelFilter = models.has(selectedModel) ? selectedModel : '';
  const query = search.trim().toLowerCase();
  const visibleBikes = bikes.filter((bike) =>
    (!modelFilter || bike.model.trim().toLowerCase() === modelFilter) &&
    (!status || shownStatus(bike) === status) &&
    (!query || bike.id.toLowerCase().includes(query) || bike.nodeId.toLowerCase().includes(query)),
  );

  return (
    <div className="admin-content space-y-5">
      <div className="admin-panel flex flex-wrap items-end gap-3">
        <label className="admin-field flex-1 min-w-36">Search by bike or lock ID
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="BP-001" />
        </label>
        <label className="admin-field">Status
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="">All statuses</option>
            {(Object.keys(BIKE_STATUS_LABEL) as ShownStatus[]).map((value) => (
              <option key={value} value={value}>{BIKE_STATUS_LABEL[value]}</option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <span>Model</span>
          <select value={modelFilter} onChange={(event) => setSelectedModel(event.target.value)}
            className="max-w-52 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2">
            <option value="">All models</option>
            {[...models.entries()].sort((left, right) => left[1].localeCompare(right[1])).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </label>
        <a href="http://192.168.4.1/servo" target="_blank" rel="noreferrer" title="Connect to the smart lock’s Wi-Fi first"
          className="flex items-center h-10 px-4 rounded-full border border-outline-variant text-sm font-semibold hover:bg-surface-container">
          Servo calibration
        </a>
        <button
          onClick={() => setAdding(true)}
          className="admin-primary"
        >
          <span className="material-symbols-outlined text-[20px]">add</span>
          Add bike
        </button>
      </div>

      <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="admin-stack-table w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-on-surface-variant">
                <th className="text-left font-semibold px-6 py-4">Bike</th>
                <th className="text-left font-semibold px-6 py-4">Model</th>
                <th className="text-left font-semibold px-6 py-4">Status</th>
                <th className="text-left font-semibold px-6 py-4">Lock</th>
                <th className="px-6 py-4" />
              </tr>
            </thead>
            <tbody>
              {visibleBikes.map((b) => (
                <tr key={b.id} className="border-t border-outline-variant/60 hover:bg-surface-container-low">
                  <td className="px-6 py-3.5 whitespace-nowrap">
                    <p className="font-bold text-on-surface">{b.id}</p>
                    <p className="text-xs text-on-surface-variant">{b.nodeId}</p>
                  </td>
                  <td data-label="Model" className="px-6 py-3.5">{b.model.trim() || 'Unspecified'}</td>
                  <td data-label="Status" className="px-6 py-3.5">
                    <span className={`text-xs font-bold px-3 py-1 rounded-full whitespace-nowrap ${STATUS_PILL[shownStatus(b)]}`}>
                      {STATUS_SHORT[shownStatus(b)]}
                    </span>
                  </td>
                  <td data-label="Lock" className="px-6 py-3.5 text-on-surface-variant">{b.status === 'in_use' ? 'Unlocked' : 'Locked'}</td>
                  <td className="px-6 py-3.5 text-right whitespace-nowrap">
                    <button
                      onClick={() => onHistory(b.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container hover:border-primary-light"
                    >
                      <span className="material-symbols-outlined text-[16px]">history</span>
                      View record
                    </button>
                    <button
                      onClick={() => setRemoving(b)}
                      disabled={b.status === 'in_use'}
                      title={b.status === 'in_use' ? 'Out on a ride — remove it after it is returned' : `Remove ${b.id}`}
                      className="ml-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-outline-variant text-xs font-semibold text-error hover:bg-error-container hover:border-error disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:border-outline-variant"
                    >
                      <span className="material-symbols-outlined text-[16px]">delete</span>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
              {bikes.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-on-surface-variant">
                    No bikes yet. Click Add bike to add the first one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {adding && (
        <AddBike
          existing={bikes}
          onClose={() => setAdding(false)}
          onAdded={reload}
        />
      )}

      {removing && <RemoveBike bike={removing} onClose={() => setRemoving(null)} onRemoved={reload} />}
    </div>
  );
}

/**
 * Confirm removal. The database decides (remove_bike, migration 011): a never-used bike is deleted,
 * a bike with rides or reports is retired so its history stays. Either way its QR code stops working.
 */
function RemoveBike({ bike, onClose, onRemoved }: { bike: BicycleItem; onClose: () => void; onRemoved: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'deleted' | 'retired' | null>(null);
  const [error, setError] = useState('');

  const remove = async () => {
    setBusy(true);
    setError('');
    const { data, error: err } = await supabase.rpc('remove_bike', { p_bike_id: bike.id });
    setBusy(false);
    if (err) {
      setError(err.message.includes('remove_bike') ? 'Run supabase/migrations/011_remove_bike.sql in Supabase first.' : err.message);
      return;
    }
    setResult(data as 'deleted' | 'retired');
    onRemoved();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => !busy && onClose()} role="dialog" aria-modal="true" aria-label={`Remove ${bike.id}`}>
      <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant/60 rounded-2xl shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        {result ? (
          <>
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined fill-icon text-[28px] text-success">check_circle</span>
              <h3 className="text-lg font-semibold">{bike.id} removed</h3>
            </div>
            <p className="text-sm text-on-surface-variant">
              {result === 'deleted'
                ? `${bike.id} was never used, so it was deleted completely.`
                : `${bike.id} is no longer part of the fleet and its QR code no longer works. Its past rides and reports are kept in the Activity Log and reports.`}
            </p>
            <p className="text-sm text-on-surface-variant">Take the QR sticker off the bike.</p>
            <button onClick={onClose} className="w-full h-11 rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-container">
              Done
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-error-container text-error flex items-center justify-center">
                <span className="material-symbols-outlined">delete</span>
              </span>
              <div>
                <h3 className="text-lg font-semibold">Remove {bike.id}?</h3>
                <p className="text-xs text-on-surface-variant">
                  {bike.nodeId}
                </p>
              </div>
            </div>
            <ul className="text-sm text-on-surface-variant space-y-1.5 list-disc ml-5">
              <li>It disappears from the Bikes list and the mobile app.</li>
              <li>Its QR code stops working right away.</li>
              <li>If it was ever ridden or reported, its history is kept.</li>
            </ul>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">
                Type <b className="font-mono text-on-surface">{bike.id}</b> to confirm
              </span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value.toUpperCase())}
                placeholder={bike.id}
                autoFocus
                className="w-full px-3 py-2.5 rounded-xl border border-outline-variant bg-surface text-sm font-mono"
              />
            </label>
            {error && <p className="text-sm text-error">{error}</p>}
            <div className="flex gap-2">
              <button onClick={onClose} disabled={busy} className="flex-1 h-11 rounded-xl border border-outline-variant text-sm font-semibold hover:bg-surface-container">
                Cancel
              </button>
              <button
                onClick={remove}
                disabled={typed.trim() !== bike.id || busy}
                className="flex-1 h-11 rounded-xl bg-error text-white text-sm font-semibold hover:opacity-90 disabled:opacity-40"
              >
                {busy ? 'Removing…' : 'Remove bike'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Next unused bike and smart-lock number. */
function suggestion(bikes: BicycleItem[]) {
  const used = bikes.map((b) => Number(b.id.match(/^BP-(\d{3})$/)?.[1] ?? 0));
  const n = String(Math.max(0, ...used) + 1).padStart(3, '0');
  return { code: `BP-${n}`, lock: `PP-LOCK-${n}` };
}

/** Form → save the bike → its QR code appears, ready to download or print. */
function AddBike({ existing, onClose, onAdded }: { existing: BicycleItem[]; onClose: () => void; onAdded: () => void }) {
  const first = suggestion(existing);
  const [code, setCode] = useState(first.code);
  const [lock, setLock] = useState(first.lock);
  const [pairingCode, setPairingCode] = useState('');
  const [model, setModel] = useState('DYCI Campus Cruiser');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [qr, setQr] = useState<{ row: BikeQr; image: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const id = code.trim().toUpperCase();
  const passkey = pairingCode.trim();
  const codeError = !CODE.test(id)
    ? 'Use the form BP-001 (BP, a dash and 3 digits) so the app can scan it.'
    : existing.some((b) => b.id === id)
      ? `${id} already exists.`
      : '';
  const lockError = lock.trim() ? '' : 'Enter the smart lock ID.';
  const pairingError = /^[0-9]{6}$/.test(passkey) ? '' : 'Enter the six-digit Bluetooth pairing code.';
  const problem = codeError || lockError || pairingError;

  const save = async () => {
    if (problem) return;
    setSaving(true);
    setError('');
    const { error: err } = await supabase.rpc('add_or_restore_bike', {
      p_bike_id: id,
      p_model: model.trim() || 'DYCI Campus Cruiser',
      p_node_id: lock.trim(),
      p_bluetooth_passkey: passkey,
    });
    if (err) {
      setSaving(false);
      setError(err.code === '23505' ? `${id} already exists.` : err.message);
      return;
    }
    onAdded();
    // bike_qr_codes() creates the secret QR code for bikes that don't have one yet (migration 010)
    const { data, error: qrErr } = await supabase.rpc('bike_qr_codes');
    const row = (data as BikeQr[] | null)?.find((r) => r.bike_id === id);
    setSaving(false);
    if (qrErr || !row) {
      setError(`${id} was added, but its QR code could not be made${qrErr ? `: ${qrErr.message}` : ''}. Open QR Codes to print it.`);
      return;
    }
    setQr({ row, image: await toImage(row.payload) });
  };

  const field = 'w-full px-3 py-2.5 rounded-xl border border-outline-variant bg-surface text-sm';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => !saving && onClose()} role="dialog" aria-modal="true" aria-label="Add bike">
      <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant/60 rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-outline-variant/60">
          <h3 className="text-lg font-semibold">{qr ? `${qr.row.bike_id} added` : 'Add bike'}</h3>
          <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-surface-container flex items-center justify-center" aria-label="Close">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {qr ? (
          <div className="p-5 space-y-4 text-center">
            <div className="bg-white rounded-2xl p-4 inline-block">
              <img src={qr.image} alt={`QR code for ${qr.row.bike_id}`} className="w-56 h-56" />
            </div>
            <p className="text-sm text-on-surface-variant">
              Print this QR code and attach it to <b className="text-on-surface">{qr.row.bike_id}</b>. Riders scan it to unlock the bike.
            </p>
            <div className="flex gap-2">
              <a
                href={qr.image}
                download={`${qr.row.bike_id}-qr-v${qr.row.version}.png`}
                className="flex-1 h-11 rounded-xl border border-outline-variant text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                Download
              </a>
              <button
                onClick={() => printCodes([qr.row])}
                className="flex-1 h-11 rounded-xl bg-primary text-on-primary text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-primary-container"
              >
                <span className="material-symbols-outlined text-[18px]">print</span>
                Print
              </button>
            </div>
            <button onClick={onClose} className="text-sm text-on-surface-variant hover:text-on-surface">
              Done
            </button>
          </div>
        ) : (
          <div className="p-5 space-y-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">Bike code (printed on the QR)</span>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="BP-011" className={`${field} font-mono font-semibold`} aria-invalid={!!codeError} aria-describedby={codeError ? 'bike-code-error' : undefined} autoFocus />
              {codeError && <span id="bike-code-error" className="block text-xs text-error">{codeError}</span>}
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">Smart lock ID</span>
              <input value={lock} onChange={(e) => setLock(e.target.value.toUpperCase())} placeholder="PP-LOCK-011" className={field} aria-invalid={!!lockError} aria-describedby={lockError ? 'bike-lock-error' : undefined} />
              {lockError && <span id="bike-lock-error" className="block text-xs text-error">{lockError}</span>}
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">Bluetooth pairing code (required)</span>
              <input type="password" inputMode="numeric" autoComplete="off" required value={pairingCode} onChange={(e) => setPairingCode(e.target.value)} className={field} aria-invalid={!!pairingError} aria-describedby={pairingError ? 'bike-pairing-help bike-pairing-error' : 'bike-pairing-help'} />
              <span id="bike-pairing-help" className="block text-xs text-on-surface-variant">Enter the six digits shown in the lock’s Serial Monitor.</span>
              {pairingError && <span id="bike-pairing-error" className="block text-xs text-error">{pairingError}</span>}
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">Bluetooth pairing code (required)</span>
              <input type="password" inputMode="numeric" autoComplete="off" required value={pairingCode} onChange={(e) => setPairingCode(e.target.value)} className={field} aria-describedby="bike-pairing-help" />
              <span id="bike-pairing-help" className="block text-xs text-on-surface-variant">Enter the six digits shown in the lock’s Serial Monitor.</span>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">Model</span>
              <input value={model} onChange={(e) => setModel(e.target.value)} className={field} />
            </label>
            <p className="text-xs text-on-surface-variant">
              Station: {STATION}
            </p>
            {error && <p role="alert" className="text-sm text-error">{error}</p>}
            <button
              onClick={save}
              disabled={!!problem || saving}
              className="w-full h-11 rounded-xl bg-primary text-on-primary text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-primary-container disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">qr_code_2</span>
              {saving ? 'Saving…' : 'Save & make QR code'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
