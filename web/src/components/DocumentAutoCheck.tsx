import { useState } from 'react';
import { supabase } from '../lib/supabase';

type Scan = { student_no: string | null; is_cor?: boolean; enrolled?: boolean; term_current?: boolean | null };

async function scanDocument(url: string, document: 'school_id' | 'cor'): Promise<Scan> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load document');
  const photo = await createImageBitmap(await response.blob());
  try {
    const scale = Math.min(1, 1600 / Math.max(photo.width, photo.height));
    const canvas = window.document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(photo.width * scale));
    canvas.height = Math.max(1, Math.round(photo.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare document');
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
    const { data, error } = await supabase.functions.invoke<Scan>('scan-cor', { body: { image, document } });
    if (error || !data || !('student_no' in data)) throw new Error('Could not read document');
    return data;
  } finally {
    photo.close();
  }
}

export function DocumentAutoCheck({ idUrl, corUrl, studentId, onEligible, reviewBusy }: {
  idUrl: string;
  corUrl: string;
  studentId: string | null;
  onEligible: () => Promise<boolean>;
  reviewBusy: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: Scan | null; cor: Scan | null } | null>(null);
  const [message, setMessage] = useState('');
  const enteredNumber = studentId?.trim();
  const numberStatus = (scan: Scan | null) => {
    if (!scan?.student_no) return 'Could not read a unique number';
    if (!enteredNumber) return 'Application has no student number';
    return scan.student_no === enteredNumber ? 'Matches application' : 'Does not match application';
  };

  async function runCheck() {
    setBusy(true);
    setResult(null);
    setMessage('');
    try {
      const [id, cor] = await Promise.allSettled([
        scanDocument(idUrl, 'school_id'), scanDocument(corUrl, 'cor'),
      ]);
      const scans = {
        id: id.status === 'fulfilled' ? id.value : null,
        cor: cor.status === 'fulfilled' ? cor.value : null,
      };
      setResult(scans);
      const documentsPassed = /^\d{4}-\d{5}$/.test(enteredNumber ?? '')
        && scans.id?.student_no === enteredNumber
        && scans.cor?.student_no === enteredNumber
        && scans.cor?.is_cor === true
        && scans.cor.enrolled === true
        && scans.cor.term_current === true;
      if (!documentsPassed || !(await onEligible())) {
        setMessage('Automatic approval criteria were not met. Continue with manual review.');
      }
    } catch {
      setMessage('Automatic approval could not be completed. Refresh the queue to check the application status.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 rounded-xl border border-outline-variant p-3 text-sm">
      <h4 className="font-bold">Automated document check</h4>
      <p className="text-xs text-on-surface-variant">This check sends the school ID and COR photos to OCR.space to read their text.</p>
      <button type="button" onClick={() => void runCheck()} disabled={busy || reviewBusy}
        className="rounded-lg border border-outline-variant px-3 py-2 text-xs font-semibold hover:bg-surface-container disabled:opacity-50">
        {busy ? 'Checking documents…' : 'Check and auto-approve if eligible'}
      </button>
      {result && <dl aria-live="polite" className="grid gap-2 sm:grid-cols-3">
        <div><dt className="font-semibold">School ID number</dt><dd>{numberStatus(result.id)}</dd></div>
        <div><dt className="font-semibold">COR student number</dt><dd>{numberStatus(result.cor)}</dd></div>
        <div><dt className="font-semibold">COR enrollment</dt><dd>{result.cor?.is_cor && result.cor.enrolled === true
          ? 'ENROLLED' : 'Enrollment not confirmed'}</dd></div>
        <div><dt className="font-semibold">COR semester</dt><dd>{result.cor?.term_current === true
          ? 'Current semester' : 'Current semester not confirmed'}</dd></div>
      </dl>}
      {message && <p role="status" className="text-xs text-on-surface-variant">{message}</p>}
    </section>
  );
}
