import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type MemberType = 'student' | 'faculty';
type CampusUser = {
  id: string;
  name: string;
  student_id: string | null;
  member_type: MemberType;
  course: string | null;
  department: string | null;
};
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
  const [users, setUsers] = useState<CampusUser[]>([]);
  const [suspensions, setSuspensions] = useState<Suspension[]>([]);
  const [memberType, setMemberType] = useState<MemberType | 'all'>('all');
  const [department, setDepartment] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [photoUser, setPhotoUser] = useState<CampusUser | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    const [profiles, history] = await Promise.all([
      supabase.from('profiles').select('id, name, student_id, member_type, course, department')
        .eq('role', 'user').order('name'),
      supabase.from('rider_suspensions')
        .select('id, rider_id, school_key, starts_on, ends_on, reason, cancelled_at, cancel_reason')
        .order('created_at', { ascending: false }),
    ]);
    const failed = profiles.error ?? history.error;
    if (failed) setError(failed.message);
    else {
      setUsers(profiles.data ?? []);
      setSuspensions(history.data ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  const departments = new Map<string, string>();
  if (memberType === 'student') {
    for (const user of users) {
      const label = user.department?.trim();
      if (user.member_type === 'student' && label) {
        departments.set(label.toLowerCase(), label);
      }
    }
  }
  const departmentFilter = departments.has(department) ? department : '';
  const query = search.trim().toLowerCase();
  const shown = users.filter((user) =>
    (memberType === 'all' || user.member_type === memberType) &&
    (!departmentFilter || user.department?.trim().toLowerCase() === departmentFilter) &&
    [user.name, user.student_id, user.course, user.department].some((value) => value?.toLowerCase().includes(query)),
  );

  return (
    <section className="max-w-7xl mx-auto my-6 bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden">
      <div className="p-4 flex flex-wrap items-end gap-3 border-b border-outline-variant">
        <label className="admin-field flex-1 min-w-40">
          Search users
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, ID, course, or department" />
        </label>
        <label className="admin-field">
          User type
          <select value={memberType} onChange={(event) => {
            setMemberType(event.target.value as MemberType | 'all');
            setDepartment('');
          }}>
            <option value="all">All users</option>
            <option value="student">Students</option>
            <option value="faculty">Faculty &amp; staff</option>
          </select>
        </label>
        {memberType === 'student' && (
          <label className="admin-field">
            Department
            <select value={departmentFilter} onChange={(event) => setDepartment(event.target.value)}>
              <option value="">All departments</option>
              {[...departments].sort((left, right) => left[1].localeCompare(right[1])).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
        )}
        <button onClick={load} disabled={loading} className="admin-primary">Refresh</button>
      </div>
      {error && <p role="alert" className="p-4 text-error">{error}</p>}
      {loading ? <p role="status" className="p-4">Loading user records…</p> : !error && (
        <div className="overflow-x-auto">
          <table className="admin-stack-table w-full text-left text-sm">
            <thead className="bg-surface-container">
              <tr>{['Name', 'User type', 'ID number', 'Course or department', 'ID picture', 'Suspension history'].map((label) =>
                <th key={label} scope="col" className="px-4 py-3">{label}</th>,
              )}</tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40">
              {shown.map((user) => {
                const key = schoolKey(user.student_id);
                const history = suspensions.filter((row) => row.rider_id === user.id || (key && row.school_key === key));
                return (
                  <tr key={user.id} className="align-top">
                    <td className="px-4 py-3 font-semibold">{user.name}</td>
                    <td data-label="User type" className="px-4 py-3"><span className="inline-block rounded-full bg-secondary-container px-2 py-0.5 text-xs font-semibold text-on-secondary-container">{user.member_type === 'student' ? 'Student' : 'Faculty & staff'}</span></td>
                    <td data-label="ID number" className="px-4 py-3">{user.student_id ?? '—'}</td>
                    <td data-label="Course or department" className="px-4 py-3">
                      {user.member_type === 'student' && user.course && <p>{user.course}</p>}
                      {user.department || (user.member_type === 'student' && user.course ? '' : '?')}
                    </td>
                    <td data-label="ID picture" className="px-4 py-3">
                      <button type="button" onClick={() => setPhotoUser(user)} aria-label={'View ID picture for ' + user.name}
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
              {!shown.length && <tr><td colSpan={6} className="p-4">No matching users.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {photoUser && <IdPicture key={photoUser.id} user={photoUser} onClose={() => setPhotoUser(null)} />}
    </section>
  );
}

function IdPicture({ user, onClose }: { user: CampusUser; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    supabase.storage.from('verification').createSignedUrl(user.id + '/id.jpg', 600).then(({ data }) => {
      if (active) setUrl(data?.signedUrl ?? null);
    });
    return () => { active = false; };
  }, [user.id]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label={'ID picture for ' + user.name}
        className="w-full max-w-lg rounded-2xl bg-surface-container-lowest p-5" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex justify-between gap-3">
          <h2 className="font-bold">{user.name} · ID picture</h2>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        {url ? <img src={url} alt={'School ID for ' + user.name} className="max-h-[70vh] w-full object-contain" />
          : <p role="status">{url === undefined ? 'Loading ID picture…' : 'ID picture unavailable.'}</p>}
      </section>
    </div>
  );
}
