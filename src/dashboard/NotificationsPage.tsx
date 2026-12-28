import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Megaphone, ShieldCheck, UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatFullDate } from '../utils/formatters';
import { NotificationItem } from '../types';

type FilterKey = 'all' | 'unread' | NotificationItem['category'];

export const NotificationsPage: React.FC = () => {
  const { notifications, unreadCount, markNotificationRead, markAllNotificationsRead } = useApp();
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = notifications.filter((n) => {
    if (filter === 'all') return true;
    if (filter === 'unread') return !n.read;
    return n.category === filter;
  });

  const getIcon = (category: NotificationItem['category']) => {
    switch (category) {
      case 'welcome':
        return <UserCheck className="h-4.5 w-4.5 text-[#2F7D95]" />;
      case 'verification':
        return <ShieldCheck className="h-4.5 w-4.5 text-[#0B2238]" />;
      case 'announcement':
        return <Megaphone className="h-4.5 w-4.5 text-amber-800" />;
      default:
        return <Bell className="h-4.5 w-4.5 text-[#4A5D6E]" />;
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B2238]">Notifications</h1>
          <p className="mt-1 text-sm text-[#4A5D6E]">
            Welcome messages, verification updates, and community announcements.
          </p>
        </div>

        <button
          type="button"
          onClick={markAllNotificationsRead}
          disabled={unreadCount === 0}
          className="inline-flex items-center gap-2 rounded-md border border-[#0B2238]/25 bg-[#F2EFE5] px-4 py-2 font-mono text-xs uppercase tracking-wider text-[#0B2238] hover:bg-[#0B2238] hover:text-[#E8E5D9] disabled:opacity-45 disabled:cursor-not-allowed transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <CheckCheck className="h-4 w-4" />
          Mark all as read
        </button>
      </div>

      {/* Interactive Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-[#DCD7C6] w-fit">
        {[
          { id: 'all' as FilterKey, label: 'All' },
          { id: 'unread' as FilterKey, label: `Unread (${unreadCount})` },
          { id: 'verification' as FilterKey, label: 'Verification' },
          { id: 'announcement' as FilterKey, label: 'Announcements' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-sm font-mono text-[11px] uppercase tracking-wider transition-colors whitespace-nowrap ${
              filter === tab.id
                ? 'bg-[#0B2238] text-[#E8E5D9]'
                : 'text-[#4A5D6E] hover:text-[#0B2238]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Notifications List */}
      <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 divide-y divide-[#0B2238]/10 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-display text-base font-semibold text-[#0B2238]">No notifications</p>
            <p className="mt-1 text-sm text-[#4A5D6E]">You are all caught up in this view.</p>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className={`p-5 flex items-start gap-4 transition-colors ${
                item.read ? 'bg-[#F2EFE5]' : 'bg-[#B8E0EC]/22'
              }`}
            >
              <div className="h-9 w-9 rounded-md bg-[#E8E5D9] border border-[#0B2238]/15 flex items-center justify-center shrink-0 mt-0.5">
                {getIcon(item.category)}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h2
                    className={`text-sm ${
                      item.read ? 'font-medium text-[#0B2238]/85' : 'font-semibold text-[#0B2238]'
                    }`}
                  >
                    {item.title}
                  </h2>
                  <span className="font-mono text-[11px] text-[#4A5D6E] whitespace-nowrap tabular-nums">
                    {formatFullDate(item.timestamp)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[#4A5D6E] leading-relaxed">{item.message}</p>

                <div className="mt-3 flex flex-wrap items-center gap-4 font-mono text-[11px]">
                  {item.actionUrl && item.actionLabel && (
                    <Link
                      to={item.actionUrl}
                      onClick={() => markNotificationRead(item.id)}
                      className="font-medium text-[#0B2238] underline underline-offset-4 hover:text-[#2F7D95]"
                    >
                      {item.actionLabel}
                    </Link>
                  )}
                  {!item.read && (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(item.id)}
                      className="text-[#4A5D6E] hover:text-[#0B2238]"
                    >
                      Mark as read
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
