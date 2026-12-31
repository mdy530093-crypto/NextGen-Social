import { useEffect, useState, useRef } from 'react';
import {
  X,
  TrendingUp,
  Copy,
  Check,
  Upload,
  ShieldCheck,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { apiFetch, uploadMediaFile } from '../lib/api.ts';
import type { BoostPackage, BoostRequestItem, PaymentSettings, PostItem } from '../types.ts';

interface BoostPostModalProps {
  post: PostItem;
  onClose: () => void;
  onSubmitted?: (request: BoostRequestItem) => void;
}

export function BoostPostModal({ post, onClose, onSubmitted }: BoostPostModalProps) {
  const [packages, setPackages] = useState<BoostPackage[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings | null>(null);
  const [selectedPkgId, setSelectedPkgId] = useState<string>('');
  const [targetAudience, setTargetAudience] = useState('All active users in Bangladesh');
  const [paymentMethod, setPaymentMethod] = useState<'bKash' | 'Nagad'>('bKash');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedReq, setSubmittedReq] = useState<BoostRequestItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ packages: BoostPackage[]; paymentSettings: PaymentSettings }>('/api/boost/packages')
      .then((res) => {
        if (!active) return;
        setPackages(res.packages);
        setPaymentSettings(res.paymentSettings);
        if (res.packages.length > 0) setSelectedPkgId(res.packages[0].id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load boost packages.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedPkg = packages.find((p) => p.id === selectedPkgId) || null;
  const adminNumber =
    paymentMethod === 'bKash'
      ? paymentSettings?.bkashNumber || '01930230434'
      : paymentSettings?.nagadNumber || '01930230434';

  function copyNumber() {
    navigator.clipboard?.writeText(adminNumber).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPkg || submitting) return;
    setError('');
    if (senderNumber.trim().length < 9) {
      setError('Enter your valid bKash/Nagad sender mobile number.');
      return;
    }
    if (transactionId.trim().length < 5) {
      setError('Enter the unique Transaction ID from your payment confirmation.');
      return;
    }
    setSubmitting(true);
    try {
      let screenshotUrl: string | null = null;
      if (screenshotFile) {
        const up = await uploadMediaFile(screenshotFile);
        screenshotUrl = up.url;
      }
      const res = await apiFetch<{ request: BoostRequestItem }>('/api/boost/requests', {
        method: 'POST',
        body: JSON.stringify({
          postId: post.id,
          packageId: selectedPkg.id,
          targetAudience: targetAudience.trim() || 'All active users in Bangladesh',
          paymentMethod,
          senderNumber: senderNumber.trim(),
          transactionId: transactionId.trim(),
          amount: selectedPkg.price,
          screenshotUrl,
        }),
      });
      setSubmittedReq(res.request);
      onSubmitted?.(res.request);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit boost request.');
    } finally {
      setSubmitting(false);
    }
  }

  const firstMedia = post.media[0];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-[#185ADB]" />
            <h3 className="font-display font-bold text-base">Boost Post</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {submittedReq ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="font-display font-bold text-lg">Boost Request Submitted</h4>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Your payment will be manually verified by an admin before the Sponsored campaign goes live.
                </p>
              </div>
              <div className="max-w-sm mx-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-left text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Request ID</span>
                  <span className="font-mono font-semibold tabular-nums">{submittedReq.requestCode}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Package</span>
                  <span className="font-medium">{submittedReq.packageName} ({submittedReq.durationDays}d)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment</span>
                  <span className="font-medium tabular-nums">
                    {submittedReq.paymentMethod} · {submittedReq.amount} {submittedReq.currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Transaction ID</span>
                  <span className="font-mono font-semibold">{submittedReq.transactionId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Status</span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">Pending Verification</span>
                </div>
              </div>
              <button
                onClick={onClose}
                className="px-6 h-10 rounded-xl bg-[#185ADB] text-white text-sm font-medium"
              >
                Done
              </button>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading boost packages...</div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Post Preview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 flex items-start gap-3">
                {firstMedia && (
                  firstMedia.mediaType === 'image' ? (
                    <img
                      src={firstMedia.url}
                      alt="Post preview"
                      className="w-16 h-16 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <video src={firstMedia.url} className="w-16 h-16 rounded-lg object-cover shrink-0" muted />
                  )
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{post.author.name}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">
                    {post.content || '[Media Post]'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    Current reach: {post.uniqueViewCount} unique views · {post.totalReactions} reactions
                  </p>
                </div>
              </div>

              {error && (
                <div className="px-3 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Step 1: Select Package */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  1. Select Boost Package
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {packages.map((pkg) => {
                    const active = selectedPkgId === pkg.id;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setSelectedPkgId(pkg.id)}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          active
                            ? 'border-[#185ADB] bg-[#185ADB]/5 dark:bg-[#185ADB]/15'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold">{pkg.name}</p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3" /> {pkg.durationDays} days
                            </p>
                          </div>
                          <span className="font-mono text-sm font-bold text-[#185ADB] tabular-nums">
                            {pkg.price} {pkg.currency}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1.5">Est. reach: {pkg.estimatedReach}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Target Audience */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Target Audience
                </label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  maxLength={160}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>

              {/* Step 2: Payment Instructions (bKash / Nagad) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-slate-900/40">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    2. Payment Method & Instructions
                  </span>
                  {selectedPkg && (
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      Total: {selectedPkg.price} {selectedPkg.currency}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['bKash', 'Nagad'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`h-10 rounded-xl border text-sm font-semibold transition-colors ${
                        paymentMethod === method
                          ? method === 'bKash'
                            ? 'border-pink-600 bg-pink-600 text-white'
                            : 'border-orange-600 bg-orange-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {method === 'bKash' ? 'বিকাশ (bKash)' : 'নগদ (Nagad)'}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {paymentSettings?.instructions ||
                    'Send Money to the number below, then enter your sender number and unique Transaction ID.'}
                </p>
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700">
                  <div>
                    <p className="text-[11px] text-slate-500">Admin {paymentMethod} Number</p>
                    <p className="font-mono text-base font-bold tabular-nums">{adminNumber}</p>
                  </div>
                  <button
                    type="button"
                    onClick={copyNumber}
                    className="px-3 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Step 3: Submit TrxID Verification Form */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Sender Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Unique Transaction ID (TrxID) *
                  </label>
                  <input
                    type="text"
                    required
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="e.g. BL84X92KQP"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono uppercase"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Payment Screenshot (Optional)
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {screenshotFile ? screenshotFile.name : 'Upload PNG/JPG proof to speed up verification'}
                  </p>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setScreenshotFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="px-3 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1.5 shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" /> {screenshotFile ? 'Change' : 'Upload'}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedPkg}
                className="w-full h-11 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white text-sm font-semibold disabled:opacity-50"
              >
                {submitting
                  ? 'Submitting Verification...'
                  : `Submit Boost Request (${selectedPkg?.price ?? 0} ${selectedPkg?.currency ?? 'BDT'})`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
