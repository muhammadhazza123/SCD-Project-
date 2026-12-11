import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import { formatDateTimeReadable } from '../lib/format';
import type { AppointmentDTO, DashboardDTO, DoctorDTO, UserDTO } from '../../shared/types';

interface DashboardViewProps {
  user: UserDTO;
  refreshKey: number;
  onRequestCancel: (appointment: AppointmentDTO) => void;
  onToast: (message: string) => void;
}

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17];

export function DashboardView({
  user,
  refreshKey,
  onRequestCancel,
  onToast,
}: DashboardViewProps) {
  const canCancel =
    user.role === 'admin' || user.role === 'receptionist' || user.role === 'patient';

  const [data, setData] = useState<DashboardDTO | null>(null);
  const [doctors, setDoctors] = useState<DoctorDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [dash, docRes] = await Promise.all([
        api.getDashboard(),
        api.listDoctors(true),
      ]);
      setData(dash);
      setDoctors(
        user.role === 'doctor' && user.doctorId
          ? docRes.doctors.filter((d) => d.id === user.doctorId)
          : docRes.doctors,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [refreshKey]);

  async function handleReminder(id: number, status: 'Completed' | 'Dismissed') {
    try {
      await api.updateReminderStatus(id, status);
      onToast(status === 'Completed' ? 'Reminder marked completed' : 'Reminder dismissed');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update reminder.');
    }
  }

  if (loading && !data) {
    return <div className="cc-card cc-mute">Loading today’s clinic overview...</div>;
  }

  if (error && !data) {
    return <div className="cc-error">{error}</div>;
  }

  const todaySchedule = data?.todaySchedule ?? [];
  const awaitingConfirmation = todaySchedule.filter((a) => a.status === 'Scheduled').length;
  const activeBoardAppts = todaySchedule.filter((a) => a.status !== 'Cancelled');

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      {error && <div className="cc-error">{error}</div>}

      {/* 4-column summary strip */}
      <div className="cc-card cc-stats">
        <div>
          <strong>{data?.metrics.todayAppointments ?? 0}</strong>
          Appointments today
        </div>
        <div>
          <strong>{awaitingConfirmation}</strong>
          Awaiting confirmation
        </div>
        <div>
          <strong>{data?.metrics.activePatients ?? 0}</strong>
          {user.role === 'patient' ? 'My profile' : 'Patients'}
        </div>
        <div>
          <strong>{data?.metrics.activeDoctors ?? 0}</strong>
          Active doctors
        </div>
      </div>

      {/* Day board timeline */}
      <div className="cc-card">
        <h2>Day board</h2>
        <div className="cc-scroll">
          <div className="cc-board">
            <div className="cc-hours">
              {HOURS.map((h) => (
                <span key={h}>{String(h).padStart(2, '0')}:00</span>
              ))}
            </div>
            {doctors.length === 0 ? (
              <div className="cc-mute" style={{ padding: '12px 0' }}>
                No active doctors configured.
              </div>
            ) : (
              doctors.map((doc) => {
                const docAppts = activeBoardAppts.filter((a) => a.doctorId === doc.id);
                return (
                  <div className="cc-board-row" key={doc.id}>
                    <b>{doc.name}</b>
                    <div className="cc-track">
                      {docAppts.map((appt) => {
                        const hour = Number(appt.startAt.slice(11, 13));
                        const col = Math.min(Math.max(hour - 8, 1), HOURS.length);
                        const isNew = appt.status === 'Scheduled';
                        return (
                          <div
                            key={appt.id}
                            className={`cc-slot ${isNew ? 'new' : ''}`}
                            style={{ gridColumn: col }}
                            title={`${appt.patientName} · ${appt.startAt.slice(11, 16)} (${appt.status})`}
                          >
                            {appt.patientName}
                            <br />
                            {appt.startAt.slice(11, 16)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Two-column Today's appointments + Reminders */}
      <div className="cc-two">
        <div className="cc-card">
          <h2>{user.role === 'patient' ? 'My appointments today' : 'Today’s appointments'}</h2>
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
                {todaySchedule.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="cc-mute">
                      No appointments scheduled for today.
                    </td>
                  </tr>
                ) : (
                  todaySchedule.map((a) => {
                    const isActive = a.status === 'Scheduled' || a.status === 'Confirmed';
                    return (
                      <tr key={a.id}>
                        <td className="tabular-nums">{a.startAt.slice(11, 16)}</td>
                        <td>{a.patientName}</td>
                        <td>{a.doctorName}</td>
                        <td>{a.reason}</td>
                        <td>
                          <span className={`cc-tag ${a.status}`}>{a.status}</span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {canCancel && isActive && (
                            <button
                              type="button"
                              className="cc-ghost danger"
                              onClick={() => onRequestCancel(a)}
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="cc-card">
          <h2>Reminders</h2>
          <ul className="cc-list">
            {(data?.pendingReminders ?? []).length === 0 ? (
              <li className="cc-mute">No pending in-app reminders.</li>
            ) : (
              data!.pendingReminders.map((rem) => (
                <li key={rem.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                    <div>
                      <span>{rem.patientName}</span>
                      <small className="tabular-nums">
                        {formatDateTimeReadable(rem.appointmentStartAt)} with {rem.doctorName}
                      </small>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="cc-ghost"
                        onClick={() => handleReminder(rem.id, 'Completed')}
                      >
                        Done
                      </button>
                      <button
                        type="button"
                        className="cc-ghost"
                        onClick={() => handleReminder(rem.id, 'Dismissed')}
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
