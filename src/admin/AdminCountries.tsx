import React from 'react';
import { CountryBarChart } from '../components/CountryBarChart';
import { COUNTRY_SUMMARIES, DEMO_PLATFORM_STATS } from '../data/mockData';

export const AdminCountries: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-nav text-3xl sm:text-4xl tracking-[0.04em] text-[#0B2238]">
          Country Statistics
        </h1>
        <p className="mt-1 font-mono text-xs text-[#4A5D6E]">
          Demonstration breakdown of expatriate members and active Random Chat participants.
        </p>
      </div>

      <div className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-6">
        <CountryBarChart data={COUNTRY_SUMMARIES} limit={12} showActiveChat />
      </div>

      <div className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#0B2238]/15 bg-[#DCD7C6]/55 font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
                <th className="px-5 py-3 font-medium">Country</th>
                <th className="px-5 py-3 font-medium">Major Cities</th>
                <th className="px-5 py-3 font-medium text-right">Members (Demo)</th>
                <th className="px-5 py-3 font-medium text-right">Share</th>
                <th className="px-5 py-3 font-medium text-right">Active Chat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0B2238]/10 text-sm">
              {COUNTRY_SUMMARIES.map((c) => {
                const share = ((c.memberCount / DEMO_PLATFORM_STATS.totalMembers) * 100).toFixed(1);
                return (
                  <tr key={c.countryCode} className="hover:bg-[#E8E5D9]/65 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-[#0B2238] whitespace-nowrap">
                      <span aria-hidden="true" className="mr-2">
                        {c.flag}
                      </span>
                      {c.country}
                    </td>
                    <td className="px-5 py-3.5 text-[#4A5D6E]">{c.majorCities.join(', ')}</td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#0B2238]">
                      {c.memberCount.toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#4A5D6E]">
                      {share}%
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#2F7D95]">
                      {c.activeChatCount}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
