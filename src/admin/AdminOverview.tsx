import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Flag, MessageCircle, ShieldCheck, Users } from 'lucide-react';
import { CountryBarChart } from '../components/CountryBarChart';
import { useApp } from '../context/AppContext';
import { COUNTRY_SUMMARIES, DEMO_PLATFORM_STATS } from '../data/mockData';

export const AdminOverview: React.FC = () => {
  const { members, verificationRequests, reportedAccounts } = useApp();

  const pendingCount = verificationRequests.filter((r) => r.status === 'pending').length;
  const openReportsCount = reportedAccounts.filter((r) => r.status === 'open').length;
  const suspendedCount = members.filter((m) => m.accountStatus === 'suspended').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-nav text-3xl sm:text-4xl tracking-[0.04em] text-[#0B2238]">
          Admin Overview
        </h1>
        <p className="mt-1 font-mono text-xs text-[#4A5D6E]">
          Aggregated mock statistics and moderation queues for ProbashiBondhu.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Total Users (Demo)',
            value: DEMO_PLATFORM_STATS.totalMembers.toLocaleString(),
            sub: `${members.length} interactive sample records`,
            icon: Users,
          },
          {
            label: 'Pending Verification',
            value: String(DEMO_PLATFORM_STATS.pendingVerifications + pendingCount - 3),
            sub: `${pendingCount} in current queue`,
            icon: ShieldCheck,
          },
          {
            label: 'Verified Members',
            value: DEMO_PLATFORM_STATS.verifiedMembers.toLocaleString(),
            sub: `${suspendedCount} currently suspended`,
            icon: ShieldCheck,
          },
          {
            label: 'Active Chat Members',
            value: DEMO_PLATFORM_STATS.activeChatMembers.toLocaleString(),
            sub: 'Simulated live count',
            icon: MessageCircle,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-5"
            >
              <div className="flex items-center justify-between">
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
                  {kpi.label}
                </p>
                <Icon className="h-4 w-4 text-[#2F7D95]" />
              </div>
              <p className="mt-2 font-nav text-3xl tracking-[0.03em] text-[#0B2238] tabular-nums">
                {kpi.value}
              </p>
              <p className="mt-1 text-xs text-[#4A5D6E]">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Queues + Country Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-nav text-xl tracking-[0.05em] text-[#0B2238]">
                Moderation Queues
              </h2>
            </div>
            <div className="divide-y divide-[#0B2238]/10">
              <Link
                to="/admin/verifications"
                className="py-3.5 flex items-center justify-between gap-4 hover:text-[#2F7D95] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <ShieldCheck className="h-4.5 w-4.5 text-[#2F7D95]" />
                  <div>
                    <p className="text-sm font-medium text-[#0B2238]">Verification Review</p>
                    <p className="text-xs text-[#4A5D6E]">Expatriate onboarding checks</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-mono text-sm tabular-nums font-medium text-[#0B2238]">
                  {pendingCount}
                  <ArrowRight className="h-4 w-4 text-[#4A5D6E]" />
                </div>
              </Link>

              <Link
                to="/admin/reports"
                className="py-3.5 flex items-center justify-between gap-4 hover:text-[#2F7D95] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Flag className="h-4.5 w-4.5 text-amber-700" />
                  <div>
                    <p className="text-sm font-medium text-[#0B2238]">Reported Accounts</p>
                    <p className="text-xs text-[#4A5D6E]">Open community safety flags</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-mono text-sm tabular-nums font-medium text-[#0B2238]">
                  {openReportsCount}
                  <ArrowRight className="h-4 w-4 text-[#4A5D6E]" />
                </div>
              </Link>

              <Link
                to="/admin/users"
                className="py-3.5 flex items-center justify-between gap-4 hover:text-[#2F7D95] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Users className="h-4.5 w-4.5 text-[#4A5D6E]" />
                  <div>
                    <p className="text-sm font-medium text-[#0B2238]">User Management</p>
                    <p className="text-xs text-[#4A5D6E]">Suspend or restore member access</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#4A5D6E]" />
              </Link>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-nav text-xl tracking-[0.05em] text-[#0B2238]">
                Country-Wise Member Statistics
              </h2>
              <p className="font-mono text-[11px] text-[#4A5D6E]">
                Mock distribution across top hubs
              </p>
            </div>
            <Link
              to="/admin/countries"
              className="font-mono text-[11px] uppercase tracking-wider text-[#2F7D95] hover:underline whitespace-nowrap"
            >
              Full breakdown
            </Link>
          </div>
          <CountryBarChart data={COUNTRY_SUMMARIES} limit={7} showActiveChat />
        </div>
      </div>
    </div>
  );
};
