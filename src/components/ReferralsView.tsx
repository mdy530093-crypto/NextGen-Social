import { useState, useEffect } from 'react';
import { Copy, Check, Share2, ShieldAlert, Wallet, ArrowDownToLine } from 'lucide-react';
import { apiFetch, formatTimeAgo } from '../lib/api.ts';
import type { ReferralSummary } from '../types.ts';

export function ReferralsView() {
  const [data, setData] = useState<ReferralSummary | null>(null);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);
  const [subView, setSubView] = useState<'referrals' | 'earnings' | 'withdraw'>('referrals');

  // Withdrawal form
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'bKash' | 'Nagad'>('bKash');
  const [accountNumber, setAccountNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    try {
      const res = await apiFetch<ReferralSummary>('/api/referrals/me');
      setData(res);
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function copy(text: string, field: 'code' | 'link') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Clipboard blocked
    }
  }

  async function shareLink() {
    if (!data) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join NEXTGEN SOCIAL',
          text: `Join me on NEXTGEN SOCIAL using my referral code ${data.referralCode}`,
          url: data.referralLink,
        });
      } catch {
        // Cancelled
      }
    } else {
      await copy(data.referralLink, 'link');
    }
  }

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    if (!data || busy) return;
    setMsg('');
    setErr('');
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setErr('Enter a valid withdrawal amount.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ withdrawal: { requestCode: string } }>('/api/referrals/withdraw', {
        method: 'POST',
        body: JSON.stringify({
          amount: num,
          method,
          accountNumber: accountNumber.trim(),
        }),
      });
      setMsg(`Withdrawal submitted (${res.withdrawal.requestCode}). Admin will review and process payout.`);
      setAmount('');
      setAccountNumber('');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to submit withdrawal.');
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
        Loading referral dashboard...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div>
          <p className="text-xs font-medium text-[#185ADB] dark:text-sky-400">
            Verified Referral Program
          </p>
          <h2 className="font-display font-bold text-2xl mt-0.5">Invite, Earn &amp; Withdraw</h2>
          <p className="text-xs text-slate-500 mt-1">
            Each invited account must be genuine and verified before qualifying for rewards
            ({data.rewardPerReferral.toFixed(2)} {data.currency} per qualified referral). Self-referrals
            and duplicate accounts are automatically blocked.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] text-slate-500">Your Referral Code</p>
              <p className="font-mono font-bold text-lg tracking-wider">{data.referralCode}</p>
            </div>
            <button
              onClick={() => copy(data.referralCode, 'code')}
              className="h-9 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
            >
              {copiedField === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedField === 'code' ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <p className="text-[11px] text-slate-500">Your Invite Link</p>
              <p className="text-xs font-mono truncate">{data.referralLink}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => copy(data.referralLink, 'link')}
                className="h-9 w-9 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                title="Copy link"
              >
                {copiedField === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={shareLink}
                className="h-9 px-3 rounded-lg bg-[#185ADB] text-white text-xs font-medium flex items-center gap-1"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
            </div>
          </div>
        </div>

        {/* Clickable KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
          <button
            type="button"
            onClick={() => setSubView('referrals')}
            className={`text-left p-2.5 rounded-xl transition-colors ${
              subView === 'referrals' ? 'bg-[#EBF1FC] dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-900'
            }`}
          >
            <p className="text-2xl font-display font-bold">{data.totalInvited}</p>
            <p className="text-xs text-[#185ADB] dark:text-sky-400 font-medium">Total Refer →</p>
          </button>
          <div className="p-2.5">
            <p className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">
              {data.successfulReferrals}
            </p>
            <p className="text-xs text-slate-500">Qualified</p>
          </div>
          <button
            type="button"
            onClick={() => setSubView('earnings')}
            className={`text-left p-2.5 rounded-xl transition-colors ${
              subView === 'earnings' ? 'bg-[#EBF1FC] dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-900'
            }`}
          >
            <p className="text-2xl font-display font-bold text-[#185ADB] dark:text-sky-400">
              {data.totalRewardsEarned.toFixed(2)} {data.currency}
            </p>
            <p className="text-xs text-[#185ADB] dark:text-sky-400 font-medium">Total Dollar →</p>
          </button>
          <button
            type="button"
            onClick={() => setSubView('withdraw')}
            className={`text-left p-2.5 rounded-xl transition-colors ${
              subView === 'withdraw' ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-900'
            }`}
          >
            <p className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">
              {(data.availableBalance ?? 0).toFixed(2)} {data.currency}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">Withdraw →</p>
          </button>
        </div>
      </div>

      {/* Referred Users Sub-View */}
      {subView === 'referrals' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-display font-bold text-base">Referred Users ({data.history.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Invited User</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Reward</th>
                  <th className="px-5 py-3 font-medium text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.history.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3">
                      <p className="font-medium">{row.referredUserName}</p>
                      <p className="text-xs text-slate-500">@{row.referredUsername}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={
                          row.status === 'qualified'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : row.status === 'fraud_review'
                            ? 'text-red-600 dark:text-red-400 font-medium inline-flex items-center gap-1'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                        }
                      >
                        {row.status === 'fraud_review' && <ShieldAlert className="w-3.5 h-3.5" />}
                        {row.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                      {row.rewardAmount.toFixed(2)} {data.currency} · {row.rewardStatus}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-slate-500 tabular-nums">
                      {formatTimeAgo(row.createdAt)}
                    </td>
                  </tr>
                ))}
                {data.history.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-xs text-slate-500">
                      No referrals recorded yet. Share your link to start tracking real invites.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Earnings Ledger Sub-View */}
      {subView === 'earnings' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#185ADB]" />
            <h3 className="font-display font-bold text-base">Dollar Earnings History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data.earningsHistory || []).map((e) => (
                  <tr key={e.id}>
                    <td className="px-5 py-3 text-xs">{e.description}</td>
                    <td className="px-4 py-3 text-xs capitalize font-medium">{e.status}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      +{e.amount.toFixed(2)} {data.currency}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-slate-500 tabular-nums">
                      {formatTimeAgo(e.createdAt)}
                    </td>
                  </tr>
                ))}
                {(!data.earningsHistory || data.earningsHistory.length === 0) && (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-xs text-slate-500">
                      No referral earnings recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Withdrawal Form & History Sub-View */}
      {subView === 'withdraw' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={handleWithdraw}
            className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <ArrowDownToLine className="w-4 h-4 text-emerald-600" />
              <h3 className="font-display font-bold text-base">Withdraw Referral Earnings</h3>
            </div>
            <p className="text-xs text-slate-500">
              Available balance:{' '}
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                {(data.availableBalance ?? 0).toFixed(2)} {data.currency}
              </span>
            </p>
            {msg && <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">{msg}</div>}
            {err && <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">{err}</div>}
            <div className="grid grid-cols-2 gap-2">
              {(['bKash', 'Nagad'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`h-10 rounded-xl border text-xs font-semibold ${
                    method === m
                      ? m === 'bKash'
                        ? 'bg-pink-600 border-pink-600 text-white'
                        : 'bg-orange-600 border-orange-600 text-white'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {m === 'bKash' ? 'বিকাশ (bKash)' : 'নগদ (Nagad)'}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Amount ({data.currency})</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.50"
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">{method} Personal Number</label>
              <input
                type="tel"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={busy || (data.availableBalance ?? 0) <= 0}
              className="w-full h-10 rounded-xl bg-[#185ADB] text-white text-sm font-medium disabled:opacity-50"
            >
              {busy ? 'Submitting...' : 'Submit Withdrawal Request'}
            </button>
          </form>

          <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display font-bold text-base">Withdrawal History</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data.withdrawals || []).map((w) => (
                <div key={w.id} className="px-5 py-3 flex items-center justify-between text-xs gap-2">
                  <div>
                    <p className="font-mono font-semibold">{w.requestCode}</p>
                    <p className="text-slate-500">{w.method} · {w.accountNumber}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-semibold tabular-nums">
                      {w.amount.toFixed(2)} {data.currency}
                    </p>
                    <p className="capitalize text-slate-500">{w.status}</p>
                  </div>
                </div>
              ))}
              {(!data.withdrawals || data.withdrawals.length === 0) && (
                <p className="px-5 py-10 text-center text-xs text-slate-500">No withdrawal requests yet.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
