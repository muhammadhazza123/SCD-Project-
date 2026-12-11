import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import type { AppointmentDTO, AppointmentStatus, DoctorDTO, UserDTO } from '../../shared/types';

interface AppointmentsViewProps {
  user: UserDTO;
  refreshKey: number;
  onRequestCancel: (appointment: AppointmentDTO) => void;
  onUpdated: () => void;
  onToast: (message: string) => void;
}

export function AppointmentsView({
  user,
  refreshKey,
  onRequestCancel,
  onUpdated,
  onToast,
}: AppointmentsViewProps) {
  const canManage = user.role === 'admin' || user.role === 'receptionist';
  const canComplete = canManage || user.role === 'doctor';
  const canCancel = canManage || user.role === 'patient';

  const [appointments, setAppointments] = useState<AppointmentDTO[]>([]);
  const [doctors, setDoctors] = useState<DoctorDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [doctorFilter, setDoctorFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [apptRes, docRes] = await Promise.all([
        api.listAppointments({
          date: dateFilter || undefined,
          doctorId: doctorFilter,
          status: statusFilter,
        }),
        api.listDoctors(false),
      ]);
      setAppointments(apptRes.appointments);
      setDoctors(docRes.doctors);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load appointments.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [refreshKey, statusFilter, doctorFilter, dateFilter]);

  async function handleStatus(id: number, status: AppointmentStatus) {
    setError(null);
    try {
      await api.updateAppointmentStatus(id, status);
      onToast(`Appointment marked ${status}`);
      onUpdated();
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update status.');
    }
  }

  return (
    <div className="cc-card">
      <div className="cc-fields" style={{ marginBottom: '14px' }}>
        <label className="cc-label">
          Date
          <input
            className="cc-input"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
        </label>
        {user.role !== 'doctor' && (
          <label className="cc-label">
            Doctor
            <select
              className="cc-select"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
            >
              <option value="All">All doctors</option>
              {doctors.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="cc-label">
          Status
          <select
            className="cc-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Confirmed">Confirmed</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
            <option value="No-show">No-show</option>
          </select>
        </label>
      </div>

      {error && (
        <div className="cc-error" style={{ marginBottom: '12px' }}>
          {error}
        </div>
      )}

      <div className="cc-scroll">
        <table className="cc-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Patient</th>
              <th>Doctor</th>
              <th>Reason</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="cc-mute">
                  Loading appointments...
                </td>
              </tr>
            ) : appointments.length === 0 ? (
              <tr>
                <td colSpan={6} className="cc-mute">
                  Nothing found. Try another filter.
                </td>
              </tr>
            ) : (
              appointments.map((a) => {
                const isActive = a.status === 'Scheduled' || a.status === 'Confirmed';
                return (
                  <tr key={a.id}>
                    <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                      {a.startAt.slice(0, 10)} {a.startAt.slice(11, 16)}
                    </td>
                    <td>{a.patientName}</td>
                    <td>{a.doctorName}</td>
                    <td>
                      {a.reason}
                      {a.cancellationReason && (
                        <small style={{ display: 'block', color: 'var(--coral)' }}>
                          {a.cancellationReason}
                        </small>
                      )}
                    </td>
                    <td>
                      <span className={`cc-tag ${a.status}`}>{a.status}</span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: '6px' }}>
                        {canManage && a.status === 'Scheduled' && (
                          <button
                            type="button"
                            className="cc-ghost"
                            onClick={() => handleStatus(a.id, 'Confirmed')}
                          >
                            Confirm
                          </button>
                        )}
                        {canComplete && isActive && (
                          <button
                            type="button"
                            className="cc-ghost"
                            onClick={() => handleStatus(a.id, 'Completed')}
                          >
                            Complete
                          </button>
                        )}
                        {canCancel && isActive && (
                          <button
                            type="button"
                            className="cc-ghost danger"
                            onClick={() => onRequestCancel(a)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
