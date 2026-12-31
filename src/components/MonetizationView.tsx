import { useState, useEffect } from 'react';
import { CheckCircle2, AlertCircle, DollarSign } from 'lucide-react';
import { apiFetch, formatTimeAgo } from '../lib/api.ts';
import { CREATOR_BANNER_IMAGE, type MonetizationSummary } from '../types.ts';

export function MonetizationView() {
  const [data, setData] = useState<MonetizationSummary | null>(null);
  const [applyNotes, setApplyNotes] = useState('');
  const [wdAmount, setWdAmount] = useState('');
  const [wdMethod, setWdMethod] = useState('Bank Transfer');
  const [wdAccount, setWdAccount] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await apiFetch<MonetizationSummary>('/api/monetization/me');
      setData(res);
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/monetization/apply', {
        method: 'POST',
        body: JSON.stringify({ notes: applyNotes.trim() }),
      });
      setMessage('Monetization application submitted for admin review.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/monetization/withdraw', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(wdAmount),
          method: wdMethod,
          accountDetails: wdAccount.trim(),
        }),
      });
      setMessage('Withdrawal request submitted.');
      setWdAmount('');
      setWdAccount('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request withdrawal.');
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
        Loading Creator Studio...
      </div>
    );
  }

  const pct = Math.min(100, Math.round((data.eligibleFollowers / data.requiredFollowers) * 100));

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="relative h-40">
          <img src={CREATOR_BANNER_IMAGE} alt="Creator Studio" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-end p-5">
            <div className="text-white">
              <p className="text-xs text-white/80">Creator Program · Status: {data.status.replace('_', ' ')}</p>
              <h2 className="font-display font-bold text-2xl">Monetization &amp; Earnings</h2>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {message && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
              {message}
            </div>
          )}

          {/* Eligibility Progress */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">Genuine Follower Milestone</span>
              <span className="font-mono tabular-nums">
                {data.eligibleFollowers.toLocaleString()} / {data.requiredFollowers.toLocaleString()} ({pct}%)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#185ADB] transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
              <div className="flex items-center gap-1.5">
                {data.eligibleFollowers >= data.requiredFollowers ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-slate-400" />
                )}
                <span>{data.requiredFollowers.toLocaleString()}+ genuine followers</span>
              </div>
              <div className="flex items-center gap-1.5">
                {data.isAccountVerified ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-500" />
                )}
                <span>Account verified</span>
              </div>
              <div className="flex items-center gap-1.5">
                {!data.hasActiveViolations ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-500" />
                )}
                <span>No policy violations</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed pt-1">
              Note: Reaching {data.requiredFollowers.toLocaleString()} followers makes your account eligible to
              apply. Earnings are never automatically guaranteed and depend on original content, genuine engagement,
              admin approval, and verified advertising revenue.
            </p>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800 tabular-nums">
            <div>
              <p className="text-xl font-display font-bold">
                {data.totalEarnings.toFixed(2)} {data.currency}
              </p>
              <p className="text-xs text-slate-500">Total Earnings</p>
            </div>
            <div>
              <p className="text-xl font-display font-bold text-emerald-600 dark:text-emerald-400">
                {data.availableBalance.toFixed(2)} {data.currency}
              </p>
              <p className="text-xs text-slate-500">Available Balance</p>
            </div>
            <div>
              <p className="text-xl font-display font-bold text-amber-600 dark:text-amber-400">
                {data.pendingBalance.toFixed(2)} {data.currency}
              </p>
              <p className="text-xs text-slate-500">Pending Balance</p>
            </div>
            <div>
              <p className="text-xl font-display font-bold">
                {data.totalViews.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">Post Views</p>
            </div>
          </div>

          {/* Application form */}
          {data.status === 'eligible' || data.status === 'rejected' || data.status === 'needs_info' ? (
            <form onSubmit={handleApply} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <h3 className="font-display font-bold text-sm">Submit Monetization Application</h3>
              {data.application?.adminNote && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Admin feedback: {data.application.adminNote}
                </p>
              )}
              <textarea
                value={applyNotes}
                onChange={(e) => setApplyNotes(e.target.value)}
                rows={2}
                placeholder="Briefly describe your original content category..."
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-xl bg-[#185ADB] text-white text-sm font-medium"
              >
                {busy ? 'Submitting...' : 'Submit Application'}
              </button>
            </form>
          ) : null}

          {/* Withdrawal request */}
          <form onSubmit={handleWithdraw} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h3 className="font-display font-bold text-sm flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-[#185ADB]" /> Request Withdrawal
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={wdAmount}
                onChange={(e) => setWdAmount(e.target.value)}
                placeholder={`Amount (${data.currency})`}
                className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
              />
              <select
                value={wdMethod}
                onChange={(e) => setWdMethod(e.target.value)}
                className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              >
                <option>Bank Transfer</option>
                <option>bKash</option>
                <option>Nagad</option>
                <option>Payoneer</option>
              </select>
              <input
                type="text"
                required
                value={wdAccount}
                onChange={(e) => setWdAccount(e.target.value)}
                placeholder="Account number / details"
                className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy || data.availableBalance <= 0}
              className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium disabled:opacity-40"
            >
              Submit Withdrawal Request
            </button>
          </form>
        </div>
      </div>

      {/* Earnings & Withdrawal history */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h3 className="font-display font-bold text-sm mb-3">Earnings History</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.earningsHistory.map((e) => (
              <div key={e.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{e.description}</p>
                  <p className="text-slate-500">{e.eligibleAdViews} ad views · {formatTimeAgo(e.createdAt)}</p>
                </div>
                <span className="font-mono font-semibold tabular-nums">
                  +{e.amount.toFixed(2)} {data.currency}
                </span>
              </div>
            ))}
            {data.earningsHistory.length === 0 && (
              <p className="text-slate-500 py-4 text-center">No earnings recorded yet.</p>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h3 className="font-display font-bold text-sm mb-3">Withdrawal History</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.withdrawalHistory.map((w) => (
              <div key={w.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{w.method} · {w.status}</p>
                  <p className="text-slate-500">{w.transactionRef || formatTimeAgo(w.createdAt)}</p>
                </div>
                <span className="font-mono font-semibold tabular-nums">
                  {w.amount.toFixed(2)} {data.currency}
                </span>
              </div>
            ))}
            {data.withdrawalHistory.length === 0 && (
              <p className="text-slate-500 py-4 text-center">No withdrawals requested yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
