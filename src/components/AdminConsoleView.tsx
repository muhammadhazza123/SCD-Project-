import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import { formatDateTimeReadable, roleDisplayLabel } from '../lib/format';
import type { AuditLogDTO, DoctorDTO, UserDTO, UserRole } from '../../shared/types';

interface AdminConsoleViewProps {
  currentUser: UserDTO;
  onToast: (message: string) => void;
}

export function AdminConsoleView({ currentUser, onToast }: AdminConsoleViewProps) {
  const [staff, setStaff] = useState<UserDTO[]>([]);
  const [doctors, setDoctors] = useState<DoctorDTO[]>([]);
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('receptionist');
  const [doctorId, setDoctorId] = useState('');

  async function loadAll() {
    setError(null);
    try {
      const [staffRes, docRes, auditRes] = await Promise.all([
        api.listStaff(),
        api.listDoctors(false),
        api.listAuditLogs({}),
      ]);
      setStaff(staffRes.staff);
      setDoctors(docRes.doctors);
      setLogs(auditRes.logs);
      if (!doctorId && docRes.doctors[0]) {
        setDoctorId(String(docRes.doctors[0].id));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load admin console.');
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.createStaff({
        username,
        fullName,
        password,
        role,
        doctorId: role === 'doctor' ? Number(doctorId) : null,
      });
      setUsername('');
      setFullName('');
      setPassword('');
      onToast('Staff account created');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to create staff account.');
    }
  }

  async function handleToggle(member: UserDTO) {
    setError(null);
    try {
      await api.updateStaff(member.id, { isActive: !member.isActive });
      onToast(`${member.username} ${member.isActive ? 'deactivated' : 'activated'}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update staff account.');
    }
  }

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      {error && <div className="cc-error">{error}</div>}

      <div className="cc-two">
        <div className="cc-card">
          <h2>Staff accounts</h2>
          <div className="cc-scroll">
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {staff.map((m) => (
                  <tr key={m.id}>
                    <td>{m.username}</td>
                    <td>{m.fullName}</td>
                    <td>{roleDisplayLabel(m.role)}</td>
                    <td>
                      <span className={`cc-tag ${m.isActive ? 'Confirmed' : 'Cancelled'}`}>
                        {m.isActive ? 'Active' : 'Pending / Inactive'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {m.id !== currentUser.id && (
                        <button
                          type="button"
                          className="cc-ghost"
                          onClick={() => handleToggle(m)}
                        >
                          {m.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <form className="cc-card" onSubmit={handleCreateStaff}>
          <h2>New staff account</h2>
          <div style={{ display: 'grid', gap: '12px' }}>
            <label className="cc-label">
              Username
              <input
                className="cc-input"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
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
              Role
              <select
                className="cc-select"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
              >
                <option value="receptionist">Receptionist</option>
                <option value="doctor">Doctor</option>
                <option value="admin">Administrator</option>
              </select>
            </label>
            {role === 'doctor' && (
              <label className="cc-label">
                Doctor profile
                <select
                  className="cc-select"
                  value={doctorId}
                  onChange={(e) => setDoctorId(e.target.value)}
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="cc-label">
              Password (min. 8 chars)
              <input
                className="cc-input"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="cc-btn">Create staff account</button>
          </div>
        </form>
      </div>

      <div className="cc-card">
        <h2>Audit log</h2>
        <div className="cc-scroll">
          <table className="cc-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                    {formatDateTimeReadable(log.createdAt)}
                  </td>
                  <td>{log.actorUsername || 'System'}</td>
                  <td>{log.action}</td>
                  <td>
                    {log.entityType}
                    {log.entityId ? ` #${log.entityId}` : ''}
                  </td>
                  <td className="cc-mute">{log.metadata || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
