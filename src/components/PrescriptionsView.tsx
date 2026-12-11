import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import { formatDateTimeReadable } from '../lib/format';
import type { AppointmentDTO, PrescriptionDTO, UserDTO } from '../../shared/types';

interface PrescriptionsViewProps {
  user: UserDTO;
  onToast: (message: string) => void;
}

export function PrescriptionsView({ user, onToast }: PrescriptionsViewProps) {
  const [appointments, setAppointments] = useState<AppointmentDTO[]>([]);
  const [selectedApptId, setSelectedApptId] = useState('');
  const [savedList, setSavedList] = useState<PrescriptionDTO[]>([]);

  const [medication, setMedication] = useState('');
  const [dosage, setDosage] = useState('');
  const [frequency, setFrequency] = useState('');
  const [duration, setDuration] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .listAppointments({ status: 'All' })
      .then((res) => {
        const eligible = res.appointments.filter((a) => a.status !== 'Cancelled');
        setAppointments(eligible);
        if (eligible[0]) {
          setSelectedApptId(String(eligible[0].id));
        }
      })
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load appointments.');
      });
  }, []);

  async function loadPrescriptions(apptId: string) {
    if (!apptId) {
      setSavedList([]);
      return;
    }
    setError(null);
    try {
      const res = await api.listPrescriptions(Number(apptId));
      setSavedList(res.prescriptions);
    } catch (err) {
      setSavedList([]);
      setError(err instanceof ApiClientError ? err.message : 'Unable to load prescriptions.');
    }
  }

  useEffect(() => {
    void loadPrescriptions(selectedApptId);
  }, [selectedApptId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedApptId) return;
    setSaving(true);
    setError(null);
    try {
      await api.createPrescription(Number(selectedApptId), {
        medication,
        dosage,
        frequency,
        duration,
        notes,
      });
      setMedication('');
      setDosage('');
      setFrequency('');
      setDuration('');
      setNotes('');
      onToast('Prescription saved');
      await loadPrescriptions(selectedApptId);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save prescription.');
    } finally {
      setSaving(false);
    }
  }

  const canAuthor = user.role === 'doctor';
  const isCustomer = user.role === 'patient';

  return (
    <div className="cc-two">
      <form className="cc-card" onSubmit={handleSubmit}>
        <h2>{isCustomer ? 'Select appointment' : 'New prescription'}</h2>
        {error && (
          <div className="cc-error" style={{ marginBottom: '12px' }}>
            {error}
          </div>
        )}
        <div className="cc-fields">
          <label className="cc-label">
            Appointment
            <select
              className="cc-select"
              value={selectedApptId}
              onChange={(e) => setSelectedApptId(e.target.value)}
            >
              {appointments.length === 0 ? (
                <option value="">No appointments found</option>
              ) : (
                appointments.map((a) => (
                  <option key={a.id} value={String(a.id)}>
                    {a.startAt.slice(0, 10)} {a.startAt.slice(11, 16)} {a.patientName} ({a.doctorName})
                  </option>
                ))
              )}
            </select>
          </label>
          {!isCustomer && (
            <>
              <label className="cc-label">
                Medication
                <input
                  className="cc-input"
                  required
                  disabled={!canAuthor}
                  value={medication}
                  onChange={(e) => setMedication(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Dosage
                <input
                  className="cc-input"
                  required
                  disabled={!canAuthor}
                  value={dosage}
                  onChange={(e) => setDosage(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Frequency
                <input
                  className="cc-input"
                  disabled={!canAuthor}
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Duration
                <input
                  className="cc-input"
                  disabled={!canAuthor}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
        {!isCustomer && (
          <label className="cc-label">
            Notes
            <textarea
              className="cc-textarea"
              rows={3}
              disabled={!canAuthor}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        )}
        <div style={{ marginTop: '14px' }}>
          {canAuthor ? (
            <button className="cc-btn" disabled={saving || !selectedApptId}>
              {saving ? 'Saving...' : 'Save prescription'}
            </button>
          ) : (
            <small className="cc-mute">
              {isCustomer
                ? 'Choose one of your appointments to review prescriptions recorded by your doctor.'
                : 'Only the attending doctor signed in may author new prescription records.'}
            </small>
          )}
        </div>
      </form>

      <div className="cc-card">
        <h2>Saved</h2>
        <ul className="cc-list">
          {savedList.length === 0 ? (
            <li className="cc-mute">No prescription records for this appointment yet.</li>
          ) : (
            savedList.map((rx) => (
              <li key={rx.id}>
                {rx.medication} ({rx.dosage})
                <small>
                  {[rx.frequency, rx.duration, formatDateTimeReadable(rx.createdAt)]
                    .filter(Boolean)
                    .join(', ')}
                </small>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
