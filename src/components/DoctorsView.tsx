import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import { WEEKDAY_NAMES } from '../lib/format';
import type {
  DoctorAvailabilityDTO,
  DoctorDTO,
  DoctorUnavailableDTO,
  UserDTO,
} from '../../shared/types';

interface DoctorsViewProps {
  user: UserDTO;
  onToast: (message: string) => void;
}

interface DoctorWithSchedule {
  doctor: DoctorDTO;
  availability: DoctorAvailabilityDTO[];
  unavailablePeriods: DoctorUnavailableDTO[];
}

const DISPLAY_DAYS = [1, 2, 3, 4, 5, 6]; // Mon-Sat

export function DoctorsView({ user, onToast }: DoctorsViewProps) {
  const isAdmin = user.role === 'admin';

  const [schedules, setSchedules] = useState<DoctorWithSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDocId, setSelectedDocId] = useState('');
  const [weekday, setWeekday] = useState('1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');

  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const docRes = await api.listDoctors(false);
      const allSchedules = await Promise.all(
        docRes.doctors.map((d) => api.getDoctorSchedule(d.id)),
      );
      setSchedules(allSchedules);
      if (!selectedDocId && docRes.doctors[0]) {
        setSelectedDocId(String(docRes.doctors[0].id));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load doctor schedules.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleAddWindow(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDocId) return;
    setError(null);
    try {
      await api.addAvailability(Number(selectedDocId), {
        weekday: Number(weekday),
        startTime,
        endTime,
      });
      onToast('Working hours updated');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to add working window.');
    }
  }

  async function handleAddLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDocId) return;
    setError(null);
    try {
      await api.addUnavailablePeriod(Number(selectedDocId), {
        startAt: leaveStart,
        endAt: leaveEnd,
        reason: leaveReason,
      });
      setLeaveStart('');
      setLeaveEnd('');
      setLeaveReason('');
      onToast('Leave period added');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to add leave period.');
    }
  }

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      {error && <div className="cc-error">{error}</div>}

      <div className="cc-card cc-scroll">
        {loading ? (
          <div className="cc-mute">Loading weekly schedules...</div>
        ) : (
          <div className="cc-week">
            <b></b>
            {DISPLAY_DAYS.map((d) => (
              <b key={d}>{WEEKDAY_NAMES[d].slice(0, 3)}</b>
            ))}
            {schedules.map(({ doctor, availability }) => (
              <React.Fragment key={doctor.id}>
                <div>
                  <b>{doctor.name}</b>
                  <br />
                  <small className="cc-mute">{doctor.specialty || 'General'}</small>
                </div>
                {DISPLAY_DAYS.map((dayNum) => {
                  const windows = availability.filter((a) => a.weekday === dayNum);
                  if (windows.length === 0) {
                    return (
                      <span key={dayNum} className="cc-week-cell off">
                        Off
                      </span>
                    );
                  }
                  return (
                    <span key={dayNum} className="cc-week-cell tabular-nums">
                      {windows.map((w) => `${w.startTime}–${w.endTime}`).join(', ')}
                    </span>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {isAdmin && schedules.length > 0 && (
        <div className="cc-two">
          <form className="cc-card" onSubmit={handleAddWindow}>
            <h2>Add working hours</h2>
            <div className="cc-fields">
              <label className="cc-label">
                Doctor
                <select
                  className="cc-select"
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                >
                  {schedules.map(({ doctor }) => (
                    <option key={doctor.id} value={String(doctor.id)}>
                      {doctor.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cc-label">
                Weekday
                <select
                  className="cc-select"
                  value={weekday}
                  onChange={(e) => setWeekday(e.target.value)}
                >
                  {WEEKDAY_NAMES.map((name, idx) => (
                    <option key={name} value={String(idx)}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cc-label">
                Start
                <input
                  className="cc-input"
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </label>
              <label className="cc-label">
                End
                <input
                  className="cc-input"
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </label>
            </div>
            <button className="cc-btn">Save window</button>
          </form>

          <form className="cc-card" onSubmit={handleAddLeave}>
            <h2>Block leave period</h2>
            <div style={{ display: 'grid', gap: '12px' }}>
              <label className="cc-label">
                Doctor
                <select
                  className="cc-select"
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                >
                  {schedules.map(({ doctor }) => (
                    <option key={doctor.id} value={String(doctor.id)}>
                      {doctor.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cc-label">
                Start
                <input
                  className="cc-input"
                  type="datetime-local"
                  required
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                />
              </label>
              <label className="cc-label">
                End
                <input
                  className="cc-input"
                  type="datetime-local"
                  required
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Reason
                <input
                  className="cc-input"
                  required
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="Conference / Leave"
                />
              </label>
              <button className="cc-btn">Block leave</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
