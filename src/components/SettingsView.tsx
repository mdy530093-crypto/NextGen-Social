import { useState } from 'react';
import { Download, Trash2, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { PublicUser } from '../types.ts';

interface SettingsViewProps {
  user: PublicUser;
  guidelines: string;
  devOtpPreview?: string;
  onUserUpdated: (user: PublicUser) => void;
  onAccountDeleted: () => void;
}

export function SettingsView({
  user,
  guidelines,
  devOtpPreview,
  onUserUpdated,
  onAccountDeleted,
}: SettingsViewProps) {
  const [otp, setOtp] = useState('');
  const [otpBanner, setOtpBanner] = useState(devOtpPreview || '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  async function handleResendOtp() {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ devOtpPreview?: string }>('/api/auth/resend-otp', {
        method: 'POST',
      });
      if (res.devOtpPreview) setOtpBanner(res.devOtpPreview);
      setMsg('A fresh 6-digit verification code has been generated.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to send OTP.');
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ otp: otp.trim() }),
      });
      onUserUpdated(res.user);
      setOtp('');
      setOtpBanner('');
      setMsg('Your account is now verified!');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Verification failed.');
    }
  }

  async function handleExport() {
    try {
      const data = await apiFetch<Record<string, unknown>>('/api/account/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nextgen-social-export-${user.username}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErr('Unable to export account data.');
    }
  }

  async function handleDelete() {
    await apiFetch('/api/account', { method: 'DELETE' });
    onAccountDeleted();
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <h2 className="font-display font-bold text-xl">Privacy &amp; Account Verification</h2>

        {err && <div className="px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">{err}</div>}
        {msg && <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">{msg}</div>}

        {user.isVerified ? (
          <div className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400 font-medium">
            <CheckCircle2 className="w-5 h-5" /> Your account is verified.
          </div>
        ) : (
          <form onSubmit={handleVerifyOtp} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#185ADB]" />
                <span className="text-sm font-semibold">Verify Account (OTP)</span>
              </div>
              <button
                type="button"
                onClick={handleResendOtp}
                className="text-xs font-medium text-[#185ADB] dark:text-sky-400 hover:underline"
              >
                Send / Resend Code
              </button>
            </div>
            {otpBanner && (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Verification Code (preview mode): <strong className="font-mono">{otpBanner}</strong>
              </p>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 6-digit OTP"
                className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-mono"
              />
              <button
                type="submit"
                disabled={otp.length !== 6}
                className="h-10 px-4 rounded-xl bg-[#185ADB] text-white text-xs font-medium disabled:opacity-40"
              >
                Verify
              </button>
            </div>
          </form>
        )}

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <h3 className="font-display font-bold text-sm">Community Guidelines</h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{guidelines}</p>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-3 items-center">
          <button
            onClick={handleExport}
            className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" /> Export My Data (JSON)
          </button>
          {confirmingDelete ? (
            <div className="flex items-center gap-2">
              <button
                onClick={handleDelete}
                className="h-10 px-4 rounded-xl bg-red-600 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" /> Confirm Permanent Delete
              </button>
              <button
                onClick={() => setConfirmingDelete(false)}
                className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmingDelete(true)}
              className="h-10 px-4 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-medium flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" /> Delete Account
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
