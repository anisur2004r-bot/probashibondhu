import React from 'react';
import { CountrySummary } from '../types';

interface CountryBarChartProps {
  data: CountrySummary[];
  limit?: number;
  showActiveChat?: boolean;
}

export const CountryBarChart: React.FC<CountryBarChartProps> = ({
  data,
  limit = 6,
  showActiveChat = false,
}) => {
  const sliced = data.slice(0, limit);
  const maxValue = Math.max(...sliced.map((d) => d.memberCount), 1);

  return (
    <div className="space-y-3.5">
      {sliced.map((item) => {
        const pct = Math.max(6, Math.round((item.memberCount / maxValue) * 100));
        return (
          <div key={item.countryCode} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <span aria-hidden="true" className="text-base leading-none shrink-0">
                  {item.flag}
                </span>
                <span className="font-medium text-[#0B2238] truncate">{item.country}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0 tabular-nums font-mono text-xs">
                {showActiveChat && (
                  <span className="text-[#4A5D6E] hidden sm:inline">
                    {item.activeChatCount} active
                  </span>
                )}
                <span className="font-medium text-[#0B2238]">
                  {item.memberCount.toLocaleString()}
                </span>
              </div>
            </div>
            <div className="h-2 w-full rounded-sm bg-[#DCD7C6] overflow-hidden">
              <div
                className="h-full rounded-sm bg-gradient-to-r from-[#0B2238] to-[#2F7D95] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
