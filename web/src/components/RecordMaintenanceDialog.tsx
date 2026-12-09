import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

const MAX_NOTES_LENGTH = 500;

type Props = {
  bikeId: string;
  onCancel: () => void;
  onSaved: () => void;
};

export function RecordMaintenanceDialog({ bikeId, onCancel, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => panel?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const completedWork = notes.trim();
    if (!completedWork) {
      setError('Describe the maintenance that was completed.');
      return;
    }

    setSaving(true);
    setError('');
    const { error: saveError } = await supabase.rpc('record_bike_service', {
      p_bike_id: bikeId,
      p_notes: completedWork,
    });
    if (saveError) {
      setError(saveError.message);
      setSaving(false);
      return;
    }
    onSaved();
  }

  return (
    <dialog ref={dialog} aria-labelledby="record-service-title"
      className="maintenance-service-dialog admin-panel m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto text-on-surface"
      onCancel={(event) => { event.preventDefault(); if (!saving) onCancel(); }}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="space-y-2">
          <h2 id="record-service-title" className="admin-heading">
            <span className="material-symbols-outlined admin-icon" aria-hidden="true">build</span>
            Record completed maintenance
          </h2>
          <p className="text-sm text-on-surface-variant">Bike <strong className="font-mono text-on-surface">{bikeId}</strong></p>
        </div>
        <label className="admin-field">
          Work completed
          <textarea required value={notes} maxLength={MAX_NOTES_LENGTH} rows={4} disabled={saving}
            onChange={(event) => { setNotes(event.target.value); setError(''); }}
            placeholder="e.g. Adjusted brakes and checked tire pressure"
            aria-describedby="service-note-count"
            className="w-full resize-y rounded-xl border border-outline-variant bg-surface px-3 py-2.5 text-sm font-normal" />
          <span id="service-note-count" className="text-right text-xs font-normal text-on-surface-variant">
            {notes.length} / {MAX_NOTES_LENGTH}
          </span>
        </label>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} onClick={onCancel}
            className="rounded-xl border border-outline-variant px-4 py-2 text-sm font-semibold hover:bg-surface-container disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={saving} className="admin-primary disabled:opacity-50">
            {saving ? 'Saving…' : 'Save maintenance'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
