import { useState, useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import type { PublicUser } from '../types.ts';

interface AdminLoginModalProps {
  onClose: () => void;
  onAdminAuthenticated: (user: PublicUser) => void;
}

export function AdminLoginModal({ onClose, onAdminAuthenticated }: AdminLoginModalProps) {
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('Platform Admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void apiFetch<{ setupRequired: boolean }>('/api/admin/status')
      .then((res) => setSetupRequired(res.setupRequired))
      .catch(() => setSetupRequired(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const endpoint = setupRequired ? '/api/admin/claim' : '/api/admin/login';
      const body = setupRequired
        ? { email: email.trim(), name: name.trim(), password }
        : { email: email.trim(), password };
      const res = await apiFetch<{ token: string; user: PublicUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(res.token);
      onAdminAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#185ADB]/15 text-[#185ADB] dark:text-sky-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-lg">
                {setupRequired ? 'Claim Admin Account' : 'Administrator Login'}
              </h3>
              <p className="text-xs text-slate-500">
                {setupRequired
                  ? 'First-run setup: set your authorized admin email and password.'
                  : 'Authorized administrator authentication required.'}
              </p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {setupRequired && (
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Admin display name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Admin Gmail / Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@domain.com"
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {setupRequired ? 'Create strong password (8+ chars)' : 'Password'}
            </label>
            <input
              type="password"
              required
              minLength={setupRequired ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy || setupRequired === null}
            className="w-full h-11 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white text-sm font-medium disabled:opacity-50"
          >
            {busy ? 'Verifying...' : setupRequired ? 'Claim & Open Admin Dashboard' : 'Sign In as Admin'}
          </button>
        </form>
      </div>
    </div>
  );
}
