import { Home, Users, PlusSquare, Bell, User } from 'lucide-react';
import type { AppView } from '../types.ts';

interface BottomNavProps {
  activeView: AppView;
  unreadNotifications: number;
  onNavigate: (view: AppView) => void;
  onCreatePost: () => void;
}

export function BottomNav({
  activeView,
  unreadNotifications,
  onNavigate,
  onCreatePost,
}: BottomNavProps) {
  const itemClass = (isActive: boolean) =>
    `flex flex-col items-center justify-center min-h-[48px] transition-colors ${
      isActive ? 'text-[#185ADB] dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
    }`;

  return (
    <nav
      aria-label="Primary mobile navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 dark:bg-[#131A26]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
    >
      <button onClick={() => onNavigate('feed')} className={itemClass(activeView === 'feed')}>
        <Home className="w-5 h-5" />
        <span className="text-[10px] font-medium mt-0.5">Home</span>
      </button>

      <button onClick={() => onNavigate('friends')} className={itemClass(activeView === 'friends')}>
        <Users className="w-5 h-5" />
        <span className="text-[10px] font-medium mt-0.5">Friends</span>
      </button>

      <button
        onClick={onCreatePost}
        aria-label="Create Post"
        className="flex flex-col items-center justify-center min-h-[48px] text-[#185ADB] dark:text-sky-400"
      >
        <div className="w-9 h-9 rounded-xl bg-[#185ADB] text-white flex items-center justify-center">
          <PlusSquare className="w-5 h-5" />
        </div>
      </button>

      <button
        onClick={() => onNavigate('notifications')}
        className={`relative ${itemClass(activeView === 'notifications')}`}
      >
        <div className="relative">
          <Bell className="w-5 h-5" />
          {unreadNotifications > 0 && (
            <span className="absolute -top-1 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
              {unreadNotifications > 9 ? '9+' : unreadNotifications}
            </span>
          )}
        </div>
        <span className="text-[10px] font-medium mt-0.5">Alerts</span>
      </button>

      <button onClick={() => onNavigate('profile')} className={itemClass(activeView === 'profile')}>
        <User className="w-5 h-5" />
        <span className="text-[10px] font-medium mt-0.5">Profile</span>
      </button>
    </nav>
  );
}
