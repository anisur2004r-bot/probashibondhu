import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { useApp } from '../context/AppContext';
import { Member } from '../types';
import { formatFullDate, getCountryFlag } from '../utils/formatters';

export const AdminUsers: React.FC = () => {
  const { members, toggleSuspendMember } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'pending'>('all');
  const [selected, setSelected] = useState<Member | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'active' && m.accountStatus !== 'active') return false;
      if (statusFilter === 'suspended' && m.accountStatus !== 'suspended') return false;
      if (statusFilter === 'pending' && m.verificationStatus !== 'pending') return false;
      if (q) {
        return (
          m.fullName.toLowerCase().includes(q) ||
          m.country.toLowerCase().includes(q) ||
          m.city.toLowerCase().includes(q) ||
          m.homeDistrict.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-nav text-3xl sm:text-4xl tracking-[0.04em] text-[#0B2238]">
          User Management
        </h1>
        <p className="mt-1 font-mono text-xs text-[#4A5D6E]">
          Review accounts and simulate suspend or restore actions on sample member data.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-[#4A5D6E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, country, city..."
            className="w-full rounded-md border border-[#0B2238]/20 bg-[#F2EFE5] pl-10 pr-4 py-2 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/70 focus:border-[#0B2238] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-[#DCD7C6] w-fit">
          {(['all', 'active', 'pending', 'suspended'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-sm font-mono text-[11px] uppercase tracking-wider transition-colors ${
                statusFilter === s
                  ? 'bg-[#0B2238] text-[#E8E5D9]'
                  : 'text-[#4A5D6E] hover:text-[#0B2238]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#0B2238]/15 bg-[#DCD7C6]/55 font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
                <th className="px-5 py-3 font-medium">Member</th>
                <th className="px-5 py-3 font-medium">Location</th>
                <th className="px-5 py-3 font-medium">Home District</th>
                <th className="px-5 py-3 font-medium">Verification</th>
                <th className="px-5 py-3 font-medium">Account</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0B2238]/10 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#4A5D6E]">
                    No members match your current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((member) => (
                  <tr key={member.id} className="hover:bg-[#E8E5D9]/65 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3 min-w-[180px]">
                        <Avatar
                          name={member.fullName}
                          src={member.avatarUrl}
                          tone={member.avatarTone}
                          size="sm"
                        />
                        <div>
                          <p className="font-medium text-[#0B2238]">{member.fullName}</p>
                          <p className="font-mono text-[11px] text-[#4A5D6E] tabular-nums">
                            Joined {formatFullDate(member.joinedDate)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-[#334A5E] whitespace-nowrap">
                      {getCountryFlag(member.countryCode)} {member.city}, {member.country}
                    </td>
                    <td className="px-5 py-3.5 text-[#334A5E] whitespace-nowrap">
                      {member.homeDistrict}
                    </td>
                    <td className="px-5 py-3.5 capitalize font-mono text-[11px] uppercase tracking-wider whitespace-nowrap">
                      <span
                        className={
                          member.verificationStatus === 'verified'
                            ? 'text-[#2F7D95]'
                            : member.verificationStatus === 'pending'
                              ? 'text-amber-700'
                              : 'text-[#4A5D6E]'
                        }
                      >
                        {member.verificationStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 capitalize font-mono text-[11px] uppercase tracking-wider whitespace-nowrap">
                      <span
                        className={
                          member.accountStatus === 'active'
                            ? 'text-[#0B2238]'
                            : 'text-rose-700'
                        }
                      >
                        {member.accountStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelected(member)}
                          className="rounded-md border border-[#0B2238]/20 px-3 py-1.5 text-xs font-medium text-[#0B2238] hover:bg-[#0B2238]/8 transition-colors"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSuspendMember(member.id)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            member.accountStatus === 'suspended'
                              ? 'bg-[#2F7D95] text-[#F2EFE5] hover:bg-[#246478]'
                              : 'border border-rose-700/30 text-rose-700 hover:bg-rose-700/10'
                          }`}
                        >
                          {member.accountStatus === 'suspended' ? 'Restore' : 'Suspend'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.fullName ?? 'Member Details'}
        description="Admin demo view · Sample record only"
        maxWidth="sm"
      >
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-3.5">
              <Avatar
                name={selected.fullName}
                src={selected.avatarUrl}
                tone={selected.avatarTone}
                size="lg"
              />
              <div>
                <p className="font-semibold text-[#0B2238]">{selected.fullName}</p>
                <p className="text-xs text-[#4A5D6E]">
                  {getCountryFlag(selected.countryCode)} {selected.city}, {selected.country}
                </p>
                <p className="text-xs text-[#4A5D6E]">Home District: {selected.homeDistrict}</p>
              </div>
            </div>
            <p className="text-[#334A5E] leading-relaxed border-t border-[#0B2238]/12 pt-3">
              {selected.aboutMe}
            </p>
            <div className="border-t border-[#0B2238]/12 pt-3 flex items-center justify-between text-xs text-[#4A5D6E]">
              <span>Demo reference email</span>
              <span className="font-mono text-[#0B2238]">
                {selected.privateEmail ?? 'hidden@example.com'}
              </span>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-md border border-[#0B2238]/25 px-4 py-2 text-xs font-medium text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleSuspendMember(selected.id);
                  setSelected(null);
                }}
                className={`rounded-md px-4 py-2 text-xs font-semibold text-[#F2EFE5] transition-colors ${
                  selected.accountStatus === 'suspended'
                    ? 'bg-[#2F7D95] hover:bg-[#246478]'
                    : 'bg-rose-700 hover:bg-rose-800'
                }`}
              >
                {selected.accountStatus === 'suspended' ? 'Restore Account' : 'Suspend Account'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
