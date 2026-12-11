import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import type { PatientDTO, UserDTO } from '../../shared/types';

interface PatientsViewProps {
  user: UserDTO;
  onToast: (message: string) => void;
}

export function PatientsView({ user, onToast }: PatientsViewProps) {
  const canEdit = user.role === 'admin' || user.role === 'receptionist';

  const [patients, setPatients] = useState<PatientDTO[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function loadPatients(q = query) {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPatients(q, false);
      setPatients(res.patients);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load patients.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPatients(query);
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  async function handleAddPatient(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await api.createPatient({ fullName, phone, email, dateOfBirth });
      setAddOpen(false);
      setFullName('');
      setPhone('');
      setEmail('');
      setDateOfBirth('');
      onToast('Patient added');
      await loadPatients();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to add patient.');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(p: PatientDTO) {
    try {
      await api.archivePatient(p.id, false);
      onToast(`${p.fullName} archived`);
      await loadPatients();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to archive patient.');
    }
  }

  return (
    <div className="cc-card">
      {user.role !== 'patient' ? (
        <div className="cc-header" style={{ marginBottom: '14px' }}>
          <input
            className="cc-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, ID or phone"
            aria-label="Search patients"
            style={{ maxWidth: '320px' }}
          />
          {canEdit && (
            <button
              type="button"
              className="cc-ghost"
              onClick={() => {
                setFormError(null);
                setAddOpen(true);
              }}
            >
              Add patient
            </button>
          )}
        </div>
      ) : (
        <h2 style={{ marginBottom: '14px' }}>My patient record</h2>
      )}

      {error && (
        <div className="cc-error" style={{ marginBottom: '12px' }}>
          {error}
        </div>
      )}

      <div className="cc-scroll">
        <table className="cc-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Phone</th>
              <th>Email</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="cc-mute">
                  Loading patient directory...
                </td>
              </tr>
            ) : patients.length === 0 ? (
              <tr>
                <td colSpan={5} className="cc-mute">
                  Nothing found. Try another search.
                </td>
              </tr>
            ) : (
              patients.map((p) => (
                <tr key={p.id}>
                  <td className="tabular-nums">P-{100 + p.id}</td>
                  <td>{p.fullName}</td>
                  <td className="tabular-nums">{p.phone}</td>
                  <td className="cc-mute">{p.email || '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    {canEdit && (
                      <button
                        type="button"
                        className="cc-ghost danger"
                        onClick={() => handleArchive(p)}
                      >
                        Archive
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {addOpen && (
        <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Add patient">
          <form className="cc-dialog" onSubmit={handleAddPatient}>
            <h2>Add patient</h2>
            {formError && <div className="cc-error">{formError}</div>}
            <label className="cc-label">
              Full name
              <input
                className="cc-input"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>
            <label className="cc-label">
              Phone
              <input
                className="cc-input"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+92-300-0100199"
              />
            </label>
            <label className="cc-label">
              Email (optional)
              <input
                className="cc-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="cc-label">
              Date of birth (optional)
              <input
                className="cc-input"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </label>
            <button className="cc-btn" disabled={saving}>
              {saving ? 'Adding...' : 'Add patient'}
            </button>
            <button
              type="button"
              className="cc-ghost"
              onClick={() => setAddOpen(false)}
            >
              Close
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
