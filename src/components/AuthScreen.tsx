import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import type { UserDTO } from '../../shared/types';

interface AuthScreenProps {
  needsSetup: boolean;
  onAuthenticated: (token: string, user: UserDTO) => void;
}

type PortalType = 'staff' | 'customer';
type AuthMode = 'login' | 'register';

export function AuthScreen({ needsSetup, onAuthenticated }: AuthScreenProps) {
  const [portal, setPortal] = useState<PortalType>('staff');
  const [staffMode, setStaffMode] = useState<AuthMode>('login');
  const [customerMode, setCustomerMode] = useState<AuthMode>('login');
  const [setupMode, setSetupMode] = useState(false);

  // Staff sign-in / setup fields
  const [staffUsername, setStaffUsername] = useState('');
  const [staffFullName, setStaffFullName] = useState('Clinic Administrator');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffConfirmPassword, setStaffConfirmPassword] = useState('');
  const [includeDemoStaff, setIncludeDemoStaff] = useState(true);

  // Staff registration fields
  const [staffRegUsername, setStaffRegUsername] = useState('');
  const [staffRegFullName, setStaffRegFullName] = useState('');
  const [staffRegRole, setStaffRegRole] = useState<'receptionist' | 'doctor'>('receptionist');
  const [staffRegDoctorId, setStaffRegDoctorId] = useState('new');
  const [staffRegSpecialty, setStaffRegSpecialty] = useState('General Practice');
  const [staffRegInviteCode, setStaffRegInviteCode] = useState('');
  const [staffRegPassword, setStaffRegPassword] = useState('');
  const [staffRegConfirmPassword, setStaffRegConfirmPassword] = useState('');
  const [doctors, setDoctors] = useState<Array<{ id: number; name: string; specialty: string | null }>>([]);

  // Customer sign-in & registration fields
  const [custLoginUsername, setCustLoginUsername] = useState('');
  const [custLoginPassword, setCustLoginPassword] = useState('');

  const [regUsername, setRegUsername] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDob, setRegDob] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (portal !== 'staff' || staffMode !== 'register' || doctors.length > 0) return;
    let cancelled = false;
    api
      .getRegistrationDoctors()
      .then((res) => {
        if (!cancelled) {
          setDoctors(res.doctors);
        }
      })
      .catch(() => {
        // Ignore doctor preload failure; user can still create a new doctor profile
      });
    return () => {
      cancelled = true;
    };
  }, [portal, staffMode, doctors.length]);

  function switchPortal(next: PortalType) {
    setPortal(next);
    setSetupMode(false);
    setError(null);
    setNotice(null);
  }

  function switchStaffMode(next: AuthMode) {
    setStaffMode(next);
    setSetupMode(false);
    setError(null);
    if (next === 'register') {
      setNotice(null);
    }
  }

  function switchCustomerMode(next: AuthMode) {
    setCustomerMode(next);
    setError(null);
    if (next === 'register') {
      setNotice(null);
    }
  }

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (staffPassword !== staffConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.bootstrapClinic({
        username: staffUsername.trim() || 'admin',
        fullName: staffFullName,
        password: staffPassword,
        includeDemoStaff,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to complete initial setup.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStaffLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (needsSetup) {
      setError('No staff accounts exist yet. Select "First-time setup" below to create the initial administrator.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.login(staffUsername, staffPassword, 'staff');
      onAuthenticated(res.token, res.user);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setError(
          `${err.message} Sign in as "admin" to activate pending staff under Staff & Audit, or register with the clinic authorization code.`,
        );
      } else {
        setError(err instanceof ApiClientError ? err.message : 'Unable to sign in right now.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStaffRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (needsSetup) {
      setError('Complete "First-time setup" first to create an administrator account.');
      return;
    }
    if (staffRegPassword !== staffRegConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const creatingNewDoc = staffRegRole === 'doctor' && staffRegDoctorId === 'new';
      const res = await api.registerStaff({
        username: staffRegUsername.trim(),
        fullName: staffRegFullName.trim(),
        role: staffRegRole,
        doctorId:
          staffRegRole === 'doctor' && !creatingNewDoc ? Number(staffRegDoctorId) : null,
        createDoctorProfile: creatingNewDoc,
        specialty: creatingNewDoc ? staffRegSpecialty.trim() : undefined,
        inviteCode: staffRegInviteCode.trim() || undefined,
        password: staffRegPassword,
      });

      setStaffRegPassword('');
      setStaffRegConfirmPassword('');
      setStaffRegInviteCode('');

      if (!res.requiresApproval) {
        setStaffUsername(res.user.username);
        setStaffPassword('');
        setStaffMode('login');
        setNotice(`Staff account "${res.user.username}" is active. Please sign in below.`);
      } else {
        setStaffRegUsername('');
        setStaffRegFullName('');
        setNotice(
          `Staff account "${res.user.username}" is saved as Pending Approval. Sign in will return 403 until an Administrator activates it under Staff & Audit.`,
        );
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        const firstFieldMsg = err.fieldErrors
          ? Object.values(err.fieldErrors).find((msg) => Boolean(msg))
          : undefined;
        setError(firstFieldMsg ? `${err.message} (${firstFieldMsg})` : err.message);
      } else {
        setError('Unable to complete staff registration right now.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCustomerRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.registerCustomer({
        username: regUsername.trim(),
        fullName: regFullName.trim(),
        phone: regPhone.trim(),
        email: regEmail.trim() || undefined,
        dateOfBirth: regDob || undefined,
        password: regPassword,
      });
      setCustLoginUsername(res.user.username);
      setCustLoginPassword('');
      setRegPassword('');
      setRegConfirmPassword('');
      setCustomerMode('login');
      setNotice(`Account "${res.user.username}" is saved. Please sign in to continue.`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        const firstFieldMsg = err.fieldErrors
          ? Object.values(err.fieldErrors).find((msg) => Boolean(msg))
          : undefined;
        setError(firstFieldMsg ? `${err.message} (${firstFieldMsg})` : err.message);
      } else {
        setError('Unable to complete registration right now.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCustomerLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.login(custLoginUsername, custLoginPassword, 'customer');
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="cc-login">
      <div className="cc-hero">
        <h1>ClinicCare</h1>
        <p>Patients, doctors and appointments in one calm workspace.</p>
        <svg viewBox="0 0 420 90" fill="none" aria-hidden="true">
          <path
            d="M0 50H120l18-30 26 60 24-48 14 18H420"
            stroke="#ff9d82"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      <div className="cc-login-form">
        <div className="cc-tabs" role="tablist" aria-label="Sign-in portal">
          <button
            type="button"
            role="tab"
            className="cc-tab"
            aria-selected={portal === 'staff'}
            onClick={() => switchPortal('staff')}
          >
            Staff portal
          </button>
          <button
            type="button"
            role="tab"
            className="cc-tab"
            aria-selected={portal === 'customer'}
            onClick={() => switchPortal('customer')}
          >
            Customer portal
          </button>
        </div>

        {portal === 'staff' ? (
          needsSetup && setupMode ? (
            <form onSubmit={handleSetupSubmit} style={{ display: 'grid', gap: '14px' }}>
              <h2>Initial clinic setup</h2>
              {error && (
                <div role="alert" className="cc-error">
                  {error}
                </div>
              )}
              <label className="cc-label">
                Administrator username
                <input
                  className="cc-input"
                  required
                  autoComplete="username"
                  placeholder="admin"
                  value={staffUsername}
                  onChange={(e) => setStaffUsername(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Full name
                <input
                  className="cc-input"
                  required
                  value={staffFullName}
                  onChange={(e) => setStaffFullName(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Password (min. 8 characters)
                <input
                  className="cc-input"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                />
              </label>
              <label className="cc-label">
                Confirm password
                <input
                  className="cc-input"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={staffConfirmPassword}
                  onChange={(e) => setStaffConfirmPassword(e.target.value)}
                />
              </label>
              <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '0.85rem', fontWeight: 400 }}>
                <input
                  type="checkbox"
                  checked={includeDemoStaff}
                  onChange={(e) => setIncludeDemoStaff(e.target.checked)}
                  style={{ width: 'auto', marginTop: '3px' }}
                />
                <span>
                  Also create synthetic staff accounts (<code>receptionist</code>, <code>dr.sara</code>, <code>dr.kamran</code>) with this password.
                </span>
              </label>
              <button type="submit" className="cc-btn" disabled={submitting}>
                {submitting ? 'Setting up...' : 'Create administrator & sign in'}
              </button>
              <button
                type="button"
                className="cc-ghost"
                onClick={() => {
                  setSetupMode(false);
                  setError(null);
                }}
              >
                Back to staff sign in
              </button>
            </form>
          ) : (
            <div style={{ display: 'grid', gap: '14px' }}>
              <div className="cc-subtabs" role="tablist" aria-label="Staff account action">
                <button
                  type="button"
                  role="tab"
                  className="cc-subtab"
                  aria-selected={staffMode === 'login'}
                  onClick={() => switchStaffMode('login')}
                >
                  Staff sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  className="cc-subtab"
                  aria-selected={staffMode === 'register'}
                  onClick={() => switchStaffMode('register')}
                >
                  Staff registration
                </button>
              </div>

              {staffMode === 'register' ? (
                <form onSubmit={handleStaffRegisterSubmit} style={{ display: 'grid', gap: '12px' }}>
                  <div>
                    <h2 style={{ marginBottom: '4px' }}>Staff registration</h2>
                    <p className="cc-mute" style={{ fontSize: '0.88rem', margin: 0 }}>
                      Enter the clinic authorization code to activate immediately, or submit for administrator approval.
                    </p>
                  </div>
                  {notice && (
                    <div role="status" className="cc-success">
                      {notice}
                    </div>
                  )}
                  {error && (
                    <div role="alert" className="cc-error">
                      {error}
                    </div>
                  )}
                  <label className="cc-label">
                    Full name
                    <input
                      className="cc-input"
                      required
                      placeholder="e.g. Dr. Nomi Khan"
                      value={staffRegFullName}
                      onChange={(e) => setStaffRegFullName(e.target.value)}
                    />
                  </label>
                  <div className="cc-fields" style={{ marginBottom: 0 }}>
                    <label className="cc-label">
                      Username
                      <input
                        className="cc-input"
                        required
                        autoComplete="username"
                        placeholder="e.g. nomi.khan"
                        value={staffRegUsername}
                        onChange={(e) => setStaffRegUsername(e.target.value)}
                      />
                    </label>
                    <label className="cc-label">
                      Role
                      <select
                        className="cc-select"
                        value={staffRegRole}
                        onChange={(e) =>
                          setStaffRegRole(e.target.value as 'receptionist' | 'doctor')
                        }
                      >
                        <option value="receptionist">Receptionist</option>
                        <option value="doctor">Doctor</option>
                      </select>
                    </label>
                  </div>
                  {staffRegRole === 'doctor' && (
                    <>
                      <label className="cc-label">
                        Doctor profile
                        <select
                          className="cc-select"
                          required
                          value={staffRegDoctorId}
                          onChange={(e) => setStaffRegDoctorId(e.target.value)}
                        >
                          <option value="new">Create new doctor profile for me</option>
                          {doctors.map((d) => (
                            <option key={d.id} value={String(d.id)}>
                              {d.name}
                              {d.specialty ? ` (${d.specialty})` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      {staffRegDoctorId === 'new' && (
                        <label className="cc-label">
                          Specialty
                          <input
                            className="cc-input"
                            placeholder="General Practice"
                            value={staffRegSpecialty}
                            onChange={(e) => setStaffRegSpecialty(e.target.value)}
                          />
                        </label>
                      )}
                    </>
                  )}
                  <label className="cc-label">
                    Staff authorization code
                    <input
                      className="cc-input"
                      type="password"
                      autoComplete="off"
                      placeholder="Clinic invite or admin passcode for immediate login"
                      value={staffRegInviteCode}
                      onChange={(e) => setStaffRegInviteCode(e.target.value)}
                    />
                    <span className="cc-mute" style={{ fontSize: '0.78rem', fontWeight: 400 }}>
                      Leave blank to submit for administrator approval (cannot sign in until activated under Staff &amp; Audit).
                    </span>
                  </label>
                  <div className="cc-fields" style={{ marginBottom: 0 }}>
                    <label className="cc-label">
                      Password
                      <input
                        className="cc-input"
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        placeholder="Min. 8 chars"
                        value={staffRegPassword}
                        onChange={(e) => setStaffRegPassword(e.target.value)}
                      />
                    </label>
                    <label className="cc-label">
                      Confirm password
                      <input
                        className="cc-input"
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        placeholder="Repeat password"
                        value={staffRegConfirmPassword}
                        onChange={(e) => setStaffRegConfirmPassword(e.target.value)}
                      />
                    </label>
                  </div>
                  <button type="submit" className="cc-btn" disabled={submitting}>
                    {submitting ? 'Submitting...' : 'Register staff account'}
                  </button>
                  <button
                    type="button"
                    className="cc-ghost"
                    onClick={() => switchStaffMode('login')}
                  >
                    Already registered? Staff sign in
                  </button>
                </form>
              ) : (
                <form onSubmit={handleStaffLoginSubmit} style={{ display: 'grid', gap: '14px' }}>
                  <div>
                    <h2 style={{ marginBottom: '4px' }}>Staff sign in</h2>
                    <p className="cc-mute" style={{ fontSize: '0.88rem', margin: 0 }}>
                      For administrators, receptionists and doctors.
                    </p>
                  </div>
                  {notice && (
                    <div role="status" className="cc-success">
                      {notice}
                    </div>
                  )}
                  {error && (
                    <div role="alert" className="cc-error">
                      {error}
                    </div>
                  )}
                  <label className="cc-label">
                    Staff username
                    <input
                      className="cc-input"
                      required
                      autoComplete="username"
                      placeholder="Enter your staff username"
                      value={staffUsername}
                      onChange={(e) => setStaffUsername(e.target.value)}
                    />
                  </label>
                  <label className="cc-label">
                    Password
                    <input
                      className="cc-input"
                      type="password"
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="cc-btn" disabled={submitting}>
                    {submitting ? 'Signing in...' : 'Sign in to staff workspace'}
                  </button>
                  <button
                    type="button"
                    className="cc-ghost"
                    onClick={() => switchStaffMode('register')}
                  >
                    New staff member? Register account
                  </button>
                  {!needsSetup && (
                    <p className="cc-mute" style={{ fontSize: '0.78rem', margin: 0, lineHeight: 1.45 }}>
                      Seeded clinic accounts use username <code>admin</code> (or <code>receptionist</code>,{' '}
                      <code>dr.sara</code>, <code>dr.kamran</code>) with your configured admin passcode. Pending
                      self-registered staff accounts require activation by <code>admin</code> under Staff &amp; Audit.
                    </p>
                  )}
                  {needsSetup && (
                    <button
                      type="button"
                      className="cc-ghost"
                      onClick={() => {
                        setSetupMode(true);
                        setStaffUsername('admin');
                        setError(null);
                      }}
                    >
                      First-time setup: create administrator
                    </button>
                  )}
                </form>
              )}
            </div>
          )
        ) : (
          <div style={{ display: 'grid', gap: '14px' }}>
            <div className="cc-subtabs" role="tablist" aria-label="Customer account action">
              <button
                type="button"
                role="tab"
                className="cc-subtab"
                aria-selected={customerMode === 'login'}
                onClick={() => switchCustomerMode('login')}
              >
                Customer sign in
              </button>
              <button
                type="button"
                role="tab"
                className="cc-subtab"
                aria-selected={customerMode === 'register'}
                onClick={() => switchCustomerMode('register')}
              >
                New registration
              </button>
            </div>

            {customerMode === 'register' ? (
              <form onSubmit={handleCustomerRegisterSubmit} style={{ display: 'grid', gap: '12px' }}>
                <div>
                  <h2 style={{ marginBottom: '4px' }}>Customer registration</h2>
                  <p className="cc-mute" style={{ fontSize: '0.88rem', margin: 0 }}>
                    Register your patient account first, then sign in.
                  </p>
                </div>
                {error && (
                  <div role="alert" className="cc-error">
                    {error}
                  </div>
                )}
                <label className="cc-label">
                  Full name
                  <input
                    className="cc-input"
                    required
                    placeholder="e.g. Ali Hassan"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                  />
                </label>
                <label className="cc-label">
                  Phone number
                  <input
                    className="cc-input"
                    type="tel"
                    required
                    placeholder="+92-300-0100199"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                  />
                </label>
                <div className="cc-fields" style={{ marginBottom: 0 }}>
                  <label className="cc-label">
                    Email (optional)
                    <input
                      className="cc-input"
                      type="email"
                      placeholder="you@example.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                    />
                  </label>
                  <label className="cc-label">
                    Date of birth
                    <input
                      className="cc-input"
                      type="date"
                      value={regDob}
                      onChange={(e) => setRegDob(e.target.value)}
                    />
                  </label>
                </div>
                <label className="cc-label">
                  Username
                  <input
                    className="cc-input"
                    required
                    autoComplete="username"
                    placeholder="Choose a username (3–32 chars)"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                  />
                </label>
                <div className="cc-fields" style={{ marginBottom: 0 }}>
                  <label className="cc-label">
                    Password
                    <input
                      className="cc-input"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Min. 8 chars"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                    />
                  </label>
                  <label className="cc-label">
                    Confirm password
                    <input
                      className="cc-input"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Repeat password"
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                    />
                  </label>
                </div>
                <button type="submit" className="cc-btn" disabled={submitting}>
                  {submitting ? 'Registering...' : 'Register account'}
                </button>
                <button
                  type="button"
                  className="cc-ghost"
                  onClick={() => switchCustomerMode('login')}
                >
                  Already registered? Sign in
                </button>
              </form>
            ) : (
              <form onSubmit={handleCustomerLoginSubmit} style={{ display: 'grid', gap: '14px' }}>
                <div>
                  <h2 style={{ marginBottom: '4px' }}>Customer sign in</h2>
                  <p className="cc-mute" style={{ fontSize: '0.88rem', margin: 0 }}>
                    Sign in with your registered customer account.
                  </p>
                </div>
                {notice && (
                  <div role="status" className="cc-success">
                    {notice}
                  </div>
                )}
                {error && (
                  <div role="alert" className="cc-error">
                    {error}
                  </div>
                )}
                <label className="cc-label">
                  Username
                  <input
                    className="cc-input"
                    required
                    autoComplete="username"
                    placeholder="Enter your customer username"
                    value={custLoginUsername}
                    onChange={(e) => setCustLoginUsername(e.target.value)}
                  />
                </label>
                <label className="cc-label">
                  Password
                  <input
                    className="cc-input"
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={custLoginPassword}
                    onChange={(e) => setCustLoginPassword(e.target.value)}
                  />
                </label>
                <button type="submit" className="cc-btn" disabled={submitting}>
                  {submitting ? 'Signing in...' : 'Sign in as customer'}
                </button>
                <button
                  type="button"
                  className="cc-ghost"
                  onClick={() => switchCustomerMode('register')}
                >
                  New customer? Register first
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
