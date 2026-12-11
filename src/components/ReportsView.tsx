import React, { useEffect, useState } from 'react';
import { api, ApiClientError } from '../lib/api';
import type { OperationalReportDTO } from '../../shared/types';

function offsetDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function ReportsView() {
  const [dateFrom, setDateFrom] = useState(offsetDate(-14));
  const [dateTo, setDateTo] = useState(offsetDate(14));
  const [report, setReport] = useState<OperationalReportDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .getOperationalReport({ dateFrom, dateTo, status: 'All' })
      .then((res) => setReport(res))
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load reports.');
      })
      .finally(() => setLoading(false));
  }, [dateFrom, dateTo]);

  function exportCsv() {
    if (!report) return;
    const lines = [
      'Doctor,Total,Completed,Cancelled,No-show,Active',
      ...report.byDoctor.map(
        (d) => `"${d.doctorName.replace(/"/g, '""')}",${d.total},${d.completed},${d.cancelled},${d.noShow},${d.active}`,
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cliniccare-report-${dateFrom}-${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxTotal = Math.max(1, ...(report?.byDoctor.map((d) => d.total) ?? [1]));

  return (
    <div className="cc-card">
      <div className="cc-header" style={{ marginBottom: '16px' }}>
        <h2>Doctor workload</h2>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }} className="no-print">
          <input
            className="cc-input"
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            style={{ width: 'auto' }}
          />
          <input
            className="cc-input"
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{ width: 'auto' }}
          />
          <button type="button" className="cc-ghost" onClick={exportCsv} disabled={!report}>
            Export CSV
          </button>
          <button type="button" className="cc-ghost" onClick={() => window.print()}>
            Print
          </button>
        </div>
      </div>

      {error ? (
        <div className="cc-error">{error}</div>
      ) : loading && !report ? (
        <div className="cc-mute">Loading operational report...</div>
      ) : report ? (
        <div>
          {report.byDoctor.map((doc) => {
            const pct = doc.total === 0 ? 0 : Math.max(8, Math.round((doc.total / maxTotal) * 100));
            return (
              <div key={doc.doctorId}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.92rem' }}>
                  <span>
                    {doc.doctorName}: <strong className="tabular-nums">{doc.total}</strong>
                  </span>
                  <span className="cc-mute tabular-nums">
                    Completed {doc.completed} · Cancelled {doc.cancelled} · No-show {doc.noShow}
                  </span>
                </div>
                <div className="cc-bar" style={{ width: `${pct}%` }} />
              </div>
            );
          })}
          <p className="tabular-nums" style={{ marginTop: '12px' }}>
            Total: {report.totals.total} · Completed: {report.totals.completed} · Cancelled:{' '}
            {report.totals.cancelled} · No-show: {report.totals.noShow}
          </p>
        </div>
      ) : null}
    </div>
  );
}
