import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type Student = { id: string; name: string; student_id: string | null; course: string | null };
type Suspension = {
  id: number;
  rider_id: string | null;
  school_key: string;
  starts_on: string;
  ends_on: string;
  reason: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

const schoolKey = (value: string | null) => (value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

export function UserManagementScreen() {
  const [students, setStudents] = useState<Student[]>([]);
  const [suspensions, setSuspensions] = useState<Suspension[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [photoStudent, setPhotoStudent] = useState<Student | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    const [profiles, history] = await Promise.all([
      supabase.from('profiles').select('id, name, student_id, course')
        .eq('role', 'user').eq('member_type', 'student').order('name'),
      supabase.from('rider_suspensions')
        .select('id, rider_id, school_key, starts_on, ends_on, reason, cancelled_at, cancel_reason')
        .order('created_at', { ascending: false }),
    ]);
    const failed = profiles.error ?? history.error;
    if (failed) setError(failed.message);
    else {
      setStudents(profiles.data ?? []);
      setSuspensions(history.data ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  const query = search.trim().toLowerCase();
  const shown = students.filter((student) =>
    [student.name, student.student_id, student.course].some((value) => value?.toLowerCase().includes(query)),
  );

  return (
    <section className="max-w-7xl mx-auto my-6 bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden">
      <div className="p-4 flex flex-wrap gap-3 border-b border-outline-variant">
        <input type="search" aria-label="Search students" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, ID number, or course"
          className="flex-1 rounded-xl border border-outline-variant bg-surface px-3 py-2 text-sm" />
        <button onClick={load} disabled={loading} className="rounded-xl border border-outline-variant px-3 py-2 text-sm">Refresh</button>
      </div>
      {error && <p role="alert" className="p-4 text-error">{error}</p>}
      {loading ? <p role="status" className="p-4">Loading student records…</p> : !error && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-container">
              <tr>{['Name', 'ID number', 'Course', 'ID picture', 'Suspension history'].map((label) =>
                <th key={label} scope="col" className="px-4 py-3">{label}</th>,
              )}</tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40">
              {shown.map((student) => {
                const key = schoolKey(student.student_id);
                const history = suspensions.filter((row) => row.rider_id === student.id || (key && row.school_key === key));
                return (
                  <tr key={student.id} className="align-top">
                    <td className="px-4 py-3 font-semibold">{student.name}</td>
                    <td className="px-4 py-3">{student.student_id ?? '—'}</td>
                    <td className="px-4 py-3">{student.course ?? '—'}</td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => setPhotoStudent(student)} aria-label={'View ID picture for ' + student.name}
                        className="rounded-lg border border-outline-variant px-3 py-1 font-semibold">View</button>
                    </td>
                    <td className="px-4 py-3">
                      {history.length ? (
                        <details>
                          <summary className="cursor-pointer">{history.length} {history.length === 1 ? 'suspension' : 'suspensions'}</summary>
                          <ul className="mt-2 space-y-2">
                            {history.map((row) => (
                              <li key={row.id}>
                                <strong>{row.starts_on} to {row.ends_on}</strong>
                                <p>{row.reason}</p>
                                {row.cancelled_at && <p>Lifted{row.cancel_reason ? ' · ' + row.cancel_reason : ''}</p>}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : 'No suspension history'}
                    </td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={5} className="p-4">No matching students.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {photoStudent && <IdPicture key={photoStudent.id} student={photoStudent} onClose={() => setPhotoStudent(null)} />}
    </section>
  );
}

function IdPicture({ student, onClose }: { student: Student; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    supabase.storage.from('verification').createSignedUrl(student.id + '/id.jpg', 600).then(({ data }) => {
      if (active) setUrl(data?.signedUrl ?? null);
    });
    return () => { active = false; };
  }, [student.id]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label={'ID picture for ' + student.name}
        className="w-full max-w-lg rounded-2xl bg-surface-container-lowest p-5" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex justify-between gap-3">
          <h2 className="font-bold">{student.name} · ID picture</h2>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        {url ? <img src={url} alt={'School ID for ' + student.name} className="max-h-[70vh] w-full object-contain" />
          : <p role="status">{url === undefined ? 'Loading ID picture…' : 'ID picture unavailable.'}</p>}
      </section>
    </div>
  );
}
