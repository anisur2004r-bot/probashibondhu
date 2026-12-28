import React from 'react';
import { useApp } from '../context/AppContext';
import { formatFullDate } from '../utils/formatters';

export const AdminReports: React.FC = () => {
  const { reportedAccounts, resolveReport } = useApp();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-nav text-3xl sm:text-4xl tracking-[0.04em] text-[#0B2238]">
          Reported Accounts
        </h1>
        <p className="mt-1 font-mono text-xs text-[#4A5D6E]">
          Evaluate flagged accounts and resolve, dismiss, or suspend access in this demonstration.
        </p>
      </div>

      <div className="space-y-4">
        {reportedAccounts.map((report) => (
          <article
            key={report.id}
            className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h2 className="font-nav text-xl tracking-[0.04em] text-[#0B2238]">
                    {report.reportedMemberName}
                  </h2>
                  <span className="font-mono text-[11px] text-[#4A5D6E]">
                    · {report.reportedCountry} · Priority: {report.severity}
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium text-[#0B2238]">{report.reason}</p>
                <p className="mt-1 text-sm text-[#334A5E] leading-relaxed">{report.details}</p>
                <p className="mt-2 font-mono text-[11px] text-[#4A5D6E]">
                  Reported by {report.reportedBy} on {formatFullDate(report.reportedDate)}
                </p>
              </div>

              <span
                className={`font-mono text-[11px] uppercase tracking-wider font-medium shrink-0 ${
                  report.status === 'open'
                    ? 'text-amber-700'
                    : report.status === 'resolved'
                      ? 'text-[#2F7D95]'
                      : 'text-[#4A5D6E]'
                }`}
              >
                {report.status}
              </span>
            </div>

            {report.status === 'open' && (
              <div className="pt-3 border-t border-[#0B2238]/12 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => resolveReport(report.id, 'dismissed', false)}
                  className="rounded-md border border-[#0B2238]/20 px-3.5 py-2 text-xs font-medium text-[#4A5D6E] hover:bg-[#0B2238]/6 hover:text-[#0B2238] transition-colors"
                >
                  Dismiss Report
                </button>
                <button
                  type="button"
                  onClick={() => resolveReport(report.id, 'resolved', false)}
                  className="rounded-md border border-[#2F7D95]/40 px-3.5 py-2 text-xs font-semibold text-[#2F7D95] hover:bg-[#B8E0EC]/30 transition-colors"
                >
                  Mark Resolved
                </button>
                <button
                  type="button"
                  onClick={() => resolveReport(report.id, 'resolved', true)}
                  className="rounded-md bg-rose-700 px-3.5 py-2 text-xs font-semibold text-[#F2EFE5] hover:bg-rose-800 transition-colors"
                >
                  Resolve &amp; Suspend User
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
};
