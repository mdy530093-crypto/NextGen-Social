import { useEffect } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch, formatTimeAgo } from '../lib/api.ts';
import { Avatar } from './Avatar.tsx';
import type { NotificationItem } from '../types.ts';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onRefresh: () => void;
  onSelectNotification?: (notification: NotificationItem) => void;
}

export function NotificationsView({
  notifications,
  onRefresh,
  onSelectNotification,
}: NotificationsViewProps) {
  useEffect(() => {
    onRefresh();
  }, []);

  async function markAllRead() {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    onRefresh();
  }

  return (
    <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
        <h2 className="font-display font-bold text-xl">Notifications</h2>
        {notifications.some((n) => !n.isRead) && (
          <button
            onClick={markAllRead}
            className="text-xs font-medium text-[#185ADB] dark:text-sky-400 flex items-center gap-1 hover:underline"
          >
            <CheckCheck className="w-4 h-4" /> Mark all read
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {notifications.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => onSelectNotification?.(n)}
            className={`w-full text-left px-4 py-3.5 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
              n.isRead ? '' : 'bg-[#EBF1FC]/60 dark:bg-blue-950/25'
            }`}
          >
            {n.actor ? (
              <Avatar src={n.actor.avatarUrl} name={n.actor.name} size="md" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#185ADB]/15 text-[#185ADB] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold">{n.title}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                {n.body}
              </p>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">{formatTimeAgo(n.createdAt)}</p>
            </div>
          </button>
        ))}

        {notifications.length === 0 && (
          <div className="p-12 text-center space-y-2">
            <Bell className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
            <p className="text-sm font-medium">You&apos;re all caught up</p>
            <p className="text-xs text-slate-500">
              Real-time alerts for followers, reactions, referrals, boosts, calls, messages, and monetization appear here.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
