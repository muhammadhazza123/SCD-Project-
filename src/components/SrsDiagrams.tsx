import React from 'react';

export function ClassDiagramSvg() {
  return (
    <svg
      viewBox="0 0 820 470"
      className="w-full h-auto border border-[#D4E4FA] rounded-xl bg-white"
      role="img"
      aria-label="ClinicCare UML Class Diagram"
    >
      <rect x="0" y="0" width="820" height="470" fill="#FFFFFF" />

      {/* User */}
      <g transform="translate(20, 20)">
        <rect width="175" height="125" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="175" height="28" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="87" y="19" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F2744">
          User
        </text>
        <text x="10" y="45" fontSize="10" fill="#2A4263">- id: number</text>
        <text x="10" y="60" fontSize="10" fill="#2A4263">- username: string</text>
        <text x="10" y="75" fontSize="10" fill="#2A4263">- passwordHash: string</text>
        <text x="10" y="90" fontSize="10" fill="#2A4263">- role: UserRole</text>
        <line x1="0" y1="98" x2="175" y2="98" stroke="#CBDDF6" />
        <text x="10" y="114" fontSize="10" fill="#1D4ED8">+ authenticate(), hasPermission()</text>
      </g>

      {/* Doctor */}
      <g transform="translate(320, 20)">
        <rect width="185" height="115" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="185" height="28" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="92" y="19" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F2744">
          Doctor
        </text>
        <text x="10" y="45" fontSize="10" fill="#2A4263">- id: number</text>
        <text x="10" y="60" fontSize="10" fill="#2A4263">- name: string</text>
        <text x="10" y="75" fontSize="10" fill="#2A4263">- specialty: string</text>
        <text x="10" y="90" fontSize="10" fill="#2A4263">- slotDurationMinutes: number</text>
        <text x="10" y="105" fontSize="10" fill="#2A4263">- isActive: boolean</text>
      </g>

      {/* DoctorAvailability */}
      <g transform="translate(600, 20)">
        <rect width="195" height="115" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="195" height="28" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="97" y="19" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F2744">
          DoctorAvailability
        </text>
        <text x="10" y="45" fontSize="10" fill="#2A4263">- id: number</text>
        <text x="10" y="60" fontSize="10" fill="#2A4263">- doctorId: number</text>
        <text x="10" y="75" fontSize="10" fill="#2A4263">- weekday: 0..6</text>
        <text x="10" y="90" fontSize="10" fill="#2A4263">- startTime, endTime: HH:MM</text>
        <text x="10" y="105" fontSize="10" fill="#2A4263">- effectiveFrom, effectiveTo</text>
      </g>

      {/* Patient */}
      <g transform="translate(20, 210)">
        <rect width="175" height="130" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="175" height="28" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="87" y="19" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F2744">
          Patient
        </text>
        <text x="10" y="45" fontSize="10" fill="#2A4263">- id: number</text>
        <text x="10" y="60" fontSize="10" fill="#2A4263">- fullName: string</text>
        <text x="10" y="75" fontSize="10" fill="#2A4263">- phone: string</text>
        <text x="10" y="90" fontSize="10" fill="#2A4263">- email, dateOfBirth</text>
        <line x1="0" y1="98" x2="175" y2="98" stroke="#CBDDF6" />
        <text x="10" y="114" fontSize="10" fill="#1D4ED8">+ validate(), normalizePhone()</text>
      </g>

      {/* Appointment */}
      <g transform="translate(310, 195)">
        <rect width="205" height="145" rx="6" fill="#EFF6FF" stroke="#1D4ED8" strokeWidth="2" />
        <rect width="205" height="28" rx="6" fill="#DBEAFE" stroke="#1D4ED8" strokeWidth="1.5" />
        <text x="102" y="19" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0F2744">
          Appointment
        </text>
        <text x="10" y="45" fontSize="10" fill="#0F2744">- id, patientId, doctorId</text>
        <text x="10" y="60" fontSize="10" fill="#0F2744">- startAt, endAt: ISO8601</text>
        <text x="10" y="75" fontSize="10" fill="#0F2744">- reason, status: Status</text>
        <text x="10" y="90" fontSize="10" fill="#0F2744">- cancellationReason: string</text>
        <line x1="0" y1="98" x2="205" y2="98" stroke="#93C5FD" />
        <text x="10" y="114" fontSize="10" fill="#1D4ED8">+ canCancel(), overlaps()</text>
        <text x="10" y="129" fontSize="10" fill="#1D4ED8">+ transitionTo(status)</text>
      </g>

      {/* Prescription */}
      <g transform="translate(600, 195)">
        <rect width="195" height="125" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="195" height="28" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="97" y="19" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F2744">
          Prescription
        </text>
        <text x="10" y="45" fontSize="10" fill="#2A4263">- id, appointmentId</text>
        <text x="10" y="60" fontSize="10" fill="#2A4263">- authorUserId: number</text>
        <text x="10" y="75" fontSize="10" fill="#2A4263">- medication, dosage</text>
        <text x="10" y="90" fontSize="10" fill="#2A4263">- frequency, duration, notes</text>
        <line x1="0" y1="98" x2="195" y2="98" stroke="#CBDDF6" />
        <text x="10" y="114" fontSize="10" fill="#1D4ED8">+ validateOwnership()</text>
      </g>

      {/* Reminder */}
      <g transform="translate(315, 375)">
        <rect width="195" height="75" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="195" height="24" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="97" y="16" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0F2744">
          Reminder
        </text>
        <text x="10" y="42" fontSize="10" fill="#2A4263">- id, appointmentId, dueAt</text>
        <text x="10" y="57" fontSize="10" fill="#2A4263">- channel: &apos;in_app&apos;, status</text>
      </g>

      {/* AuditLog */}
      <g transform="translate(20, 375)">
        <rect width="195" height="75" rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.5" />
        <rect width="195" height="24" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.5" />
        <text x="97" y="16" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0F2744">
          AuditLog
        </text>
        <text x="10" y="42" fontSize="10" fill="#2A4263">- id, actorId, action</text>
        <text x="10" y="57" fontSize="10" fill="#2A4263">- entityType, entityId, createdAt</text>
      </g>

      {/* Connectors */}
      <line x1="195" y1="75" x2="320" y2="75" stroke="#4B6484" strokeWidth="1.2" />
      <text x="255" y="68" textAnchor="middle" fontSize="9" fill="#4B6484">0..1 links 0..1</text>

      <line x1="505" y1="75" x2="600" y2="75" stroke="#4B6484" strokeWidth="1.2" />
      <text x="552" y="68" textAnchor="middle" fontSize="9" fill="#4B6484">1 to 0..*</text>

      <line x1="412" y1="135" x2="412" y2="195" stroke="#4B6484" strokeWidth="1.2" />
      <text x="430" y="168" fontSize="9" fill="#4B6484">1..*</text>

      <line x1="195" y1="270" x2="310" y2="270" stroke="#4B6484" strokeWidth="1.2" />
      <text x="252" y="262" textAnchor="middle" fontSize="9" fill="#4B6484">1 has 0..*</text>

      <line x1="515" y1="260" x2="600" y2="260" stroke="#4B6484" strokeWidth="1.2" />
      <text x="557" y="252" textAnchor="middle" fontSize="9" fill="#4B6484">1 to 0..*</text>

      <line x1="412" y1="340" x2="412" y2="375" stroke="#4B6484" strokeWidth="1.2" />
      <text x="430" y="362" fontSize="9" fill="#4B6484">0..*</text>

      <line x1="110" y1="145" x2="110" y2="375" stroke="#94A3B8" strokeDasharray="4 3" strokeWidth="1.2" />
      <text x="118" y="365" fontSize="9" fill="#647D9B">authors 0..*</text>
    </svg>
  );
}

export function SequenceDiagramSvg() {
  const actors = [
    { x: 65, label: 'Receptionist' },
    { x: 205, label: 'ApptRoute' },
    { x: 350, label: 'AuthMiddleware' },
    { x: 505, label: 'ApptService' },
    { x: 660, label: 'Repositories' },
    { x: 775, label: 'SQLite DB' },
  ];

  const messages = [
    { y: 85, from: 65, to: 205, label: '1. POST /api/appointments' },
    { y: 120, from: 205, to: 350, label: '2. requireAuth & role check' },
    { y: 155, from: 350, to: 205, label: '3. actor verified (receptionist/admin)', dashed: true },
    { y: 190, from: 205, to: 505, label: '4. book(actor, input)' },
    { y: 225, from: 505, to: 660, label: '5. verify patient, doctor, hours, future' },
    { y: 260, from: 505, to: 775, label: '6. BEGIN IMMEDIATE' },
    { y: 295, from: 505, to: 660, label: '7. findActiveOverlaps(doctorId, start, end)' },
    { y: 330, from: 660, to: 775, label: '8. SELECT overlaps / INSERT appt+reminder+audit' },
    { y: 365, from: 775, to: 505, label: '9. COMMIT (or ROLLBACK on conflict)', dashed: true },
    { y: 400, from: 205, to: 65, label: '10. HTTP 201 AppointmentDTO / 409 Conflict', dashed: true },
  ];

  return (
    <svg
      viewBox="0 0 840 430"
      className="w-full h-auto border border-[#D4E4FA] rounded-xl bg-white"
      role="img"
      aria-label="Appointment Booking Sequence Diagram"
    >
      <rect x="0" y="0" width="840" height="430" fill="#FFFFFF" />
      <defs>
        <marker id="arrowBlue" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
          <path d="M0,0 L0,6 L7,3 z" fill="#2563EB" />
        </marker>
      </defs>

      {actors.map((a) => (
        <g key={a.label}>
          <rect
            x={a.x - 52}
            y={15}
            width="104"
            height="32"
            rx="6"
            fill="#EFF6FF"
            stroke="#2563EB"
            strokeWidth="1.4"
          />
          <text x={a.x} y={35} textAnchor="middle" fontSize="11" fontWeight="600" fill="#0F2744">
            {a.label}
          </text>
          <line
            x1={a.x}
            y1={47}
            x2={a.x}
            y2={415}
            stroke="#CBDDF6"
            strokeDasharray="4 4"
            strokeWidth="1.3"
          />
        </g>
      ))}

      {messages.map((m) => (
        <g key={m.y}>
          <line
            x1={m.from}
            y1={m.y}
            x2={m.to}
            y2={m.y}
            stroke="#2563EB"
            strokeWidth="1.3"
            strokeDasharray={m.dashed ? '5 3' : undefined}
            markerEnd="url(#arrowBlue)"
          />
          <text
            x={(m.from + m.to) / 2}
            y={m.y - 6}
            textAnchor="middle"
            fontSize="10"
            fill="#1E3A5F"
          >
            {m.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function ActivityDiagramSvg() {
  const steps = [
    { y: 20, label: 'Start: Receive Booking Request', fill: '#EFF6FF', stroke: '#2563EB' },
    { y: 78, label: 'Authenticated & Role ∈ {admin, receptionist}?', fill: '#FFFFFF', stroke: '#0284C7' },
    { y: 136, label: 'Validate IDs, DateTime Format, Duration & Reason', fill: '#FFFFFF', stroke: '#2563EB' },
    { y: 194, label: 'Patient Active & Doctor Active & Future Timestamp?', fill: '#FFFFFF', stroke: '#0284C7' },
    { y: 252, label: 'Within Doctor Working Hours & Outside Leave?', fill: '#FFFFFF', stroke: '#2563EB' },
    { y: 310, label: 'BEGIN IMMEDIATE → Zero Active Overlaps?', fill: '#EFF6FF', stroke: '#1D4ED8' },
    { y: 368, label: 'Insert Appointment + Reminder + AuditLog → COMMIT', fill: '#DBEAFE', stroke: '#1D4ED8' },
  ];

  return (
    <svg
      viewBox="0 0 760 430"
      className="w-full h-auto border border-[#D4E4FA] rounded-xl bg-white"
      role="img"
      aria-label="Appointment Booking Activity Diagram"
    >
      <rect x="0" y="0" width="760" height="430" fill="#FFFFFF" />
      <defs>
        <marker id="actArrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
          <path d="M0,0 L0,6 L6,3 z" fill="#2563EB" />
        </marker>
      </defs>

      {steps.map((s, idx) => (
        <g key={s.y}>
          <rect
            x="80"
            y={s.y}
            width="360"
            height="36"
            rx="8"
            fill={s.fill}
            stroke={s.stroke}
            strokeWidth="1.5"
          />
          <text x="260" y={s.y + 22} textAnchor="middle" fontSize="11.5" fontWeight="500" fill="#0F2744">
            {s.label}
          </text>
          {idx < steps.length - 1 && (
            <line
              x1="260"
              y1={s.y + 36}
              x2="260"
              y2={steps[idx + 1].y}
              stroke="#2563EB"
              strokeWidth="1.4"
              markerEnd="url(#actArrow)"
            />
          )}
        </g>
      ))}

      {/* Failure Exit */}
      <rect x="520" y="180" width="205" height="72" rx="8" fill="#FFF1F2" stroke="#E11D48" strokeWidth="1.5" />
      <text x="622" y="208" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#9F1239">
        Validation / Conflict Exit
      </text>
      <text x="622" y="228" textAnchor="middle" fontSize="10" fill="#BE123C">
        ROLLBACK &amp; Return Safe Error
      </text>

      {[96, 212, 270, 328].map((yPos) => (
        <g key={yPos}>
          <line
            x1="440"
            y1={yPos}
            x2="520"
            y2={216}
            stroke="#E11D48"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />
          <text x="462" y={yPos - 4} fontSize="9.5" fill="#BE123C">No</text>
        </g>
      ))}
    </svg>
  );
}

export function ErDiagramSvg() {
  const tables = [
    { x: 20, y: 20, title: 'users', cols: ['PK id', 'username (UQ)', 'password_hash', 'role, is_active', 'FK doctor_id'] },
    { x: 230, y: 20, title: 'doctors', cols: ['PK id', 'name', 'specialty', 'slot_duration_minutes', 'is_active'] },
    { x: 455, y: 20, title: 'doctor_availability', cols: ['PK id', 'FK doctor_id', 'weekday (0..6)', 'start_time, end_time', 'effective_from/to'] },
    { x: 455, y: 155, title: 'doctor_unavailable_periods', cols: ['PK id', 'FK doctor_id', 'start_at, end_at', 'reason'] },
    { x: 20, y: 175, title: 'patients', cols: ['PK id', 'full_name', 'phone', 'email, date_of_birth', 'notes, is_active'] },
    { x: 230, y: 175, title: 'appointments', cols: ['PK id', 'FK patient_id', 'FK doctor_id', 'start_at, end_at', 'status, reason', 'FK created_by'] },
    { x: 455, y: 280, title: 'prescriptions', cols: ['PK id', 'FK appointment_id', 'FK author_user_id', 'medication, dosage', 'frequency, duration'] },
    { x: 230, y: 340, title: 'reminders', cols: ['PK id', 'FK appointment_id', 'due_at', 'channel, status'] },
    { x: 20, y: 340, title: 'audit_log', cols: ['PK id', 'FK actor_id', 'action, entity_type', 'entity_id, created_at', 'metadata'] },
  ];

  return (
    <svg
      viewBox="0 0 680 455"
      className="w-full h-auto border border-[#D4E4FA] rounded-xl bg-white"
      role="img"
      aria-label="ClinicCare SQLite Entity Relationship Diagram"
    >
      <rect x="0" y="0" width="680" height="455" fill="#FFFFFF" />

      {/* Lines */}
      <line x1="190" y1="70" x2="230" y2="70" stroke="#647D9B" strokeWidth="1.2" />
      <line x1="400" y1="65" x2="455" y2="65" stroke="#647D9B" strokeWidth="1.2" />
      <line x1="400" y1="100" x2="455" y2="195" stroke="#647D9B" strokeWidth="1.2" />
      <line x1="315" y1="130" x2="315" y2="175" stroke="#2563EB" strokeWidth="1.4" />
      <line x1="190" y1="230" x2="230" y2="230" stroke="#2563EB" strokeWidth="1.4" />
      <line x1="400" y1="245" x2="455" y2="315" stroke="#2563EB" strokeWidth="1.4" />
      <line x1="315" y1="305" x2="315" y2="340" stroke="#2563EB" strokeWidth="1.4" />
      <line x1="95" y1="130" x2="95" y2="340" stroke="#94A3B8" strokeDasharray="4 3" strokeWidth="1.2" />

      {tables.map((t) => {
        const height = 30 + t.cols.length * 16;
        return (
          <g key={t.title} transform={`translate(${t.x}, ${t.y})`}>
            <rect width="195" height={height} rx="6" fill="#F8FBFF" stroke="#2563EB" strokeWidth="1.3" />
            <rect width="195" height="24" rx="6" fill="#EFF6FF" stroke="#2563EB" strokeWidth="1.3" />
            <text x="10" y="16" fontSize="11" fontWeight="700" fill="#0F2744">
              {t.title}
            </text>
            {t.cols.map((c, idx) => (
              <text key={c} x="10" y={40 + idx * 16} fontSize="9.5" fill="#2A4263">
                {c}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
