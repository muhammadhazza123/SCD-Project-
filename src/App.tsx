import React, { useEffect, useState } from 'react';
import { api, ApiClientError, setAuthToken } from './lib/api';
import { roleDisplayLabel, todayLocalDate } from './lib/format';
import type {
  AppointmentDTO,
  DoctorDTO,
  PatientDTO,
  TimeSlotDTO,
  UserDTO,
} from '../shared/types';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AppointmentsView } from './components/AppointmentsView';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { DoctorsView } from './components/DoctorsView';
import { PatientsView } from './components/PatientsView';
import { PrescriptionsView } from './components/PrescriptionsView';
import { ReportsView } from './components/ReportsView';

type RouteKey =
  | 'dashboard'
  | 'patients'
  | 'appointments'
  | 'doctors'
  | 'prescriptions'
  | 'reports'
  | 'admin';

const ROUTE_TITLES: Record<RouteKey, string> = {
  dashboard: 'Today at the clinic',
  patients: 'Patients',
  appointments: 'Appointments',
  doctors: 'Doctor schedules',
  prescriptions: 'Prescriptions',
  reports: 'Reports',
  admin: 'Staff & Audit',
};

function readHashRoute(): RouteKey {
  const raw = window.location.hash.replace(/^#/, '') as RouteKey;
  return raw in ROUTE_TITLES ? raw : 'dashboard';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<UserDTO | null>(null);
  const [route, setRoute] = useState<RouteKey>(readHashRoute);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Global Book Appointment dialog state
  const [bookOpen, setBookOpen] = useState(false);
  const [patients, setPatients] = useState<PatientDTO[]>([]);
  const [doctors, setDoctors] = useState<DoctorDTO[]>([]);
  const [bookPatientId, setBookPatientId] = useState('');
  const [bookDoctorId, setBookDoctorId] = useState('');
  const [bookDate, setBookDate] = useState(todayLocalDate());
  const [bookSlots, setBookSlots] = useState<TimeSlotDTO[]>([]);
  const [bookTime, setBookTime] = useState('09:00');
  const [bookReason, setBookReason] = useState('');
  const [bookError, setBookError] = useState<string | null>(null);
  const [bookingBusy, setBookingBusy] = useState(false);

  // Global Cancel Appointment dialog state
  const [cancelTarget, setCancelTarget] = useState<AppointmentDTO | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  function showToast(message: string) {
    setToastMsg(message);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === message ? null : curr));
    }, 2600);
  }

  useEffect(() => {
    const onHash = () => setRoute(readHashRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getSetupStatus()
      .then((res) => {
        if (!cancelled) setNeedsSetup(res.needsSetup);
      })
      .catch(() => {
        if (!cancelled) setNeedsSetup(false);
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load slots when Book dialog is open
  useEffect(() => {
    if (!bookOpen || !bookDoctorId || !bookDate) return;
    let cancelled = false;
    api
      .getDoctorSlots(Number(bookDoctorId), bookDate)
      .then((res) => {
        if (!cancelled) {
          setBookSlots(res.slots);
          const firstOpen = res.slots.find((s) => s.available);
          if (firstOpen) {
            setBookTime(firstOpen.startAt.slice(11, 16));
          }
        }
      })
      .catch(() => {
        if (!cancelled) setBookSlots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [bookOpen, bookDoctorId, bookDate]);

  function navigateTo(next: RouteKey) {
    window.location.hash = `#${next}`;
    setRoute(next);
  }

  function handleAuthenticated(token: string, authedUser: UserDTO) {
    setAuthToken(token);
    setNeedsSetup(false);
    setUser(authedUser);
    navigateTo('dashboard');
  }

  async function handleSignOut() {
    try {
      await api.logout();
    } catch {
      // Ignore logout network error
    } finally {
      setAuthToken(null);
      setUser(null);
    }
  }

  async function openBookDialog() {
    setBookError(null);
    setBookReason('');
    setBookDate(todayLocalDate());
    setBookOpen(true);
    try {
      if (user?.role === 'patient') {
        const docRes = await api.listDoctors(true);
        setPatients([]);
        setDoctors(docRes.doctors);
        setBookPatientId(String(user.patientId ?? ''));
        if (docRes.doctors[0]) setBookDoctorId(String(docRes.doctors[0].id));
      } else {
        const [patRes, docRes] = await Promise.all([
          api.listPatients('', false),
          api.listDoctors(true),
        ]);
        setPatients(patRes.patients);
        setDoctors(docRes.doctors);
        if (patRes.patients[0]) setBookPatientId(String(patRes.patients[0].id));
        if (docRes.doctors[0]) setBookDoctorId(String(docRes.doctors[0].id));
      }
    } catch (err) {
      setBookError(err instanceof ApiClientError ? err.message : 'Unable to load booking options.');
    }
  }

  async function handleBookSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBookingBusy(true);
    setBookError(null);
    try {
      await api.bookAppointment({
        patientId: Number(bookPatientId),
        doctorId: Number(bookDoctorId),
        startAt: `${bookDate}T${bookTime}`,
        reason: bookReason,
      });
      setBookOpen(false);
      setRefreshKey((k) => k + 1);
      showToast(
        bookDate !== todayLocalDate()
          ? `Appointment booked for ${bookDate}`
          : 'Appointment booked',
      );
    } catch (err) {
      setBookError(err instanceof ApiClientError ? err.message : 'Unable to book appointment.');
    } finally {
      setBookingBusy(false);
    }
  }

  async function handleCancelSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelBusy(true);
    setCancelError(null);
    try {
      await api.cancelAppointment(cancelTarget.id, cancelReason);
      setCancelTarget(null);
      setCancelReason('');
      setRefreshKey((k) => k + 1);
      showToast('Appointment cancelled');
    } catch (err) {
      setCancelError(err instanceof ApiClientError ? err.message : 'Unable to cancel appointment.');
    } finally {
      setCancelBusy(false);
    }
  }

  if (booting) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }} className="cc-mute">
        Loading ClinicCare...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen needsSetup={needsSetup} onAuthenticated={handleAuthenticated} />;
  }

  const isCustomer = user.role === 'patient';
  const canBook =
    user.role === 'admin' || user.role === 'receptionist' || isCustomer;

  const navLinks: Array<{ id: RouteKey; label: string; show: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', show: true },
    { id: 'patients', label: isCustomer ? 'My profile' : 'Patients', show: true },
    { id: 'appointments', label: isCustomer ? 'My appointments' : 'Appointments', show: true },
    { id: 'doctors', label: 'Doctor schedules', show: true },
    {
      id: 'prescriptions',
      label: 'Prescriptions',
      show: user.role === 'doctor' || user.role === 'admin' || isCustomer,
    },
    { id: 'reports', label: 'Reports', show: user.role === 'admin' },
    { id: 'admin', label: 'Staff & Audit', show: user.role === 'admin' },
  ];

  const activeRoute =
    navLinks.some((n) => n.id === route && n.show) ? route : 'dashboard';

  const pageTitle = isCustomer
    ? activeRoute === 'dashboard'
      ? 'My clinic overview'
      : activeRoute === 'patients'
        ? 'My profile'
        : activeRoute === 'appointments'
          ? 'My appointments'
          : ROUTE_TITLES[activeRoute]
    : ROUTE_TITLES[activeRoute];

  const availableSlots = bookSlots.filter((s) => s.available);

  return (
    <div className="cc-app">
      <aside className="cc-aside no-print">
        <b className="cc-aside-brand">ClinicCare</b>
        {navLinks
          .filter((n) => n.show)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              className="cc-nav-btn"
              aria-current={activeRoute === item.id ? 'page' : undefined}
              onClick={() => navigateTo(item.id)}
            >
              <span>{item.label}</span>
            </button>
          ))}
        <div className="cc-aside-footer">
          <div style={{ padding: '0 12px', fontSize: '0.82rem', opacity: 0.85 }}>
            <div>{user.fullName}</div>
            <div style={{ opacity: 0.7 }}>{roleDisplayLabel(user.role)}</div>
          </div>
          <button type="button" className="cc-nav-btn" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="cc-main">
        <header className="cc-header no-print">
          <h1>{pageTitle}</h1>
          {canBook && (
            <button type="button" className="cc-btn" onClick={openBookDialog}>
              Book appointment
            </button>
          )}
        </header>

        <div>
          {activeRoute === 'dashboard' && (
            <DashboardView
              user={user}
              refreshKey={refreshKey}
              onRequestCancel={(a) => {
                setCancelTarget(a);
                setCancelReason('');
                setCancelError(null);
              }}
              onToast={showToast}
            />
          )}
          {activeRoute === 'patients' && <PatientsView user={user} onToast={showToast} />}
          {activeRoute === 'appointments' && (
            <AppointmentsView
              user={user}
              refreshKey={refreshKey}
              onRequestCancel={(a) => {
                setCancelTarget(a);
                setCancelReason('');
                setCancelError(null);
              }}
              onUpdated={() => setRefreshKey((k) => k + 1)}
              onToast={showToast}
            />
          )}
          {activeRoute === 'doctors' && <DoctorsView user={user} onToast={showToast} />}
          {activeRoute === 'prescriptions' && <PrescriptionsView user={user} onToast={showToast} />}
          {activeRoute === 'reports' && <ReportsView />}
          {activeRoute === 'admin' && user.role === 'admin' && (
            <AdminConsoleView currentUser={user} onToast={showToast} />
          )}
        </div>
      </main>

      {/* Book Appointment Dialog */}
      {bookOpen && (
        <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Book appointment">
          <form className="cc-dialog" onSubmit={handleBookSubmit}>
            <h2>Book appointment</h2>
            {bookError && <div className="cc-error">{bookError}</div>}
            {isCustomer ? (
              <label className="cc-label">
                Patient
                <input className="cc-input" value={user.fullName} readOnly disabled />
              </label>
            ) : (
              <label className="cc-label">
                Patient
                <select
                  className="cc-select"
                  required
                  value={bookPatientId}
                  onChange={(e) => setBookPatientId(e.target.value)}
                >
                  {patients.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="cc-label">
              Doctor
              <select
                className="cc-select"
                required
                value={bookDoctorId}
                onChange={(e) => setBookDoctorId(e.target.value)}
              >
                {doctors.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="cc-label">
              Date
              <input
                className="cc-input"
                type="date"
                required
                value={bookDate}
                onChange={(e) => setBookDate(e.target.value)}
              />
            </label>
            <label className="cc-label">
              Time
              {availableSlots.length > 0 ? (
                <select
                  className="cc-select"
                  value={bookTime}
                  onChange={(e) => setBookTime(e.target.value)}
                >
                  {availableSlots.map((slot) => {
                    const t = slot.startAt.slice(11, 16);
                    return (
                      <option key={slot.startAt} value={t}>
                        {slot.label}
                      </option>
                    );
                  })}
                </select>
              ) : (
                <input
                  className="cc-input"
                  type="time"
                  required
                  value={bookTime}
                  onChange={(e) => setBookTime(e.target.value)}
                />
              )}
            </label>
            <label className="cc-label">
              Reason
              <input
                className="cc-input"
                required
                value={bookReason}
                onChange={(e) => setBookReason(e.target.value)}
              />
            </label>
            <button className="cc-btn" disabled={bookingBusy}>
              {bookingBusy ? 'Booking...' : 'Book appointment'}
            </button>
            <button type="button" className="cc-ghost" onClick={() => setBookOpen(false)}>
              Close
            </button>
          </form>
        </div>
      )}

      {/* Cancel Appointment Dialog */}
      {cancelTarget && (
        <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Cancel appointment">
          <form className="cc-dialog" onSubmit={handleCancelSubmit}>
            <h2>Cancel appointment</h2>
            <p className="cc-mute" style={{ fontSize: '0.9rem' }}>
              {cancelTarget.patientName} · {cancelTarget.startAt.slice(0, 10)} {cancelTarget.startAt.slice(11, 16)}
            </p>
            {cancelError && <div className="cc-error">{cancelError}</div>}
            <label className="cc-label">
              Reason
              <textarea
                className="cc-textarea"
                required
                minLength={3}
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </label>
            <button className="cc-btn" disabled={cancelBusy}>
              {cancelBusy ? 'Cancelling...' : 'Cancel appointment'}
            </button>
            <button
              type="button"
              className="cc-ghost"
              onClick={() => setCancelTarget(null)}
            >
              Keep it
            </button>
          </form>
        </div>
      )}

      {toastMsg && (
        <div className="cc-toast" role="status">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
