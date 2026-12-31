import { useState, useEffect } from 'react';
import { Eye, EyeOff, ArrowRight, ShieldCheck, Moon, Sun } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { APP_ICON_IMAGE, HERO_SOCIAL_IMAGE, type AppSettingsPublic, type PublicUser } from '../types.ts';

interface AuthScreenProps {
  appName: string;
  settings?: AppSettingsPublic | null;
  initialReferralCode?: string;
  darkMode: boolean;
  onToggleDark: () => void;
  onAuthenticated: (user: PublicUser, devOtpPreview?: string) => void;
  onOpenAdminLogin: () => void;
}

type Mode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthScreen({
  appName,
  settings,
  initialReferralCode = '',
  darkMode,
  onToggleDark,
  onAuthenticated,
  onOpenAdminLogin,
}: AuthScreenProps) {
  const [mode, setMode] = useState<Mode>(initialReferralCode ? 'register' : 'login');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Register fields
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [authMethod, setAuthMethod] = useState<'email' | 'phone'>('email');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);

  // Reset fields
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devResetPreview, setDevResetPreview] = useState('');

  useEffect(() => {
    if (initialReferralCode) {
      setReferralCode(initialReferralCode.toUpperCase());
      setMode('register');
    }
  }, [initialReferralCode]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (identifier.trim().toUpperCase() === 'ADMIN') {
      onOpenAdminLogin();
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!acceptTerms || !acceptPrivacy) {
      setError('Please accept both the Terms & Conditions and Privacy Policy.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: PublicUser;
        devOtpPreview?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          email: authMethod === 'email' ? email.trim() : '',
          phone: authMethod === 'phone' ? phone.trim() : '',
          password,
          dob,
          referralCode: referralCode.trim().toUpperCase(),
          acceptTerms: true,
          acceptPrivacy: true,
          authProvider: authMethod,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.devOtpPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; devResetPreview?: string }>(
        '/api/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ identifier: identifier.trim() }),
        },
      );
      setNotice(res.message);
      if (res.devResetPreview) setDevResetPreview(res.devResetPreview);
      setMode('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          code: resetCode.trim(),
          newPassword,
        }),
      });
      setNotice('Password updated. You can sign in now.');
      setMode('login');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  }

  const displayLogo = settings?.appLogoUrl || APP_ICON_IMAGE;
  const displayHero = settings?.splashScreenUrl || HERO_SOCIAL_IMAGE;
  const headline =
    mode === 'register'
      ? settings?.registerHeadline || 'Create your verified NextGen Social account'
      : settings?.loginHeadline || 'Connect globally. Share freely. Grow your community.';
  const subtitle =
    mode === 'register'
      ? settings?.registerSubtitle || 'Use your real email address or mobile number to get started.'
      : settings?.appDescription ||
        'Publish stories, photos, and videos. Chat instantly with real-time Messenger, voice & video calling, verified referrals, and creator monetization.';

  return (
    <div className="min-h-screen bg-[#F2F4F8] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Compact single-row header */}
      <header className="w-full max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src={displayLogo}
            alt={appName}
            className="w-8 h-8 rounded-lg object-cover"
          />
          <span className="font-display font-bold text-lg tracking-tight whitespace-nowrap">
            {appName}
          </span>
        </div>
        <button
          onClick={onToggleDark}
          aria-label="Toggle theme"
          className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
        >
          {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left editorial welcome */}
        <section className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <p className="text-xs font-medium text-[#185ADB] dark:text-sky-400">
              Global Social Network · Real-Time Messaging · Creator Growth
            </p>
            <h1 className="font-display font-extrabold text-3xl sm:text-5xl leading-[1.08] tracking-tight text-balance">
              {headline}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
              {subtitle}
            </p>
            {settings?.supportEmail && (
              <p className="text-xs text-slate-500">
                Support: {settings.supportEmail}
                {settings.contactNumber ? ` · ${settings.contactNumber}` : ''}
              </p>
            )}
          </div>

          <div className="relative rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 aspect-[16/9] bg-slate-200 dark:bg-slate-900">
            <img
              src={displayHero}
              alt={appName}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent flex items-end p-5">
              <div className="text-white">
                <p className="font-display font-semibold text-base">
                  Built for Android &amp; Desktop
                </p>
                <p className="text-xs text-white/80 mt-0.5">
                  News Feed · Music Stories · Voice &amp; Video Calls · Post Boost · Admin Portal
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right authentication card */}
        <section className="lg:col-span-5 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-center">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); setNotice(''); }}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#131A26] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); setNotice(''); }}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#131A26] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
              {devResetPreview && (
                <div className="mt-1 font-mono font-semibold">Reset Code: {devResetPreview}</div>
              )}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Email, mobile number, or username
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 px-3.5 pr-11 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); setError(''); setNotice(''); }}
                  className="text-[#185ADB] dark:text-sky-400 hover:underline font-medium"
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={onOpenAdminLogin}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1"
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Admin Portal
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {busy ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Full name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ayesha Rahman"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9._]/g, ''))}
                    placeholder="ayesha.r"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                </div>
              </div>

              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMethod('email')}
                  className={`px-3 py-1.5 rounded-lg font-medium border transition-colors ${
                    authMethod === 'email'
                      ? 'border-[#185ADB] bg-[#EBF1FC] dark:bg-blue-950/40 text-[#185ADB] dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Use Email
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMethod('phone')}
                  className={`px-3 py-1.5 rounded-lg font-medium border transition-colors ${
                    authMethod === 'phone'
                      ? 'border-[#185ADB] bg-[#EBF1FC] dark:bg-blue-950/40 text-[#185ADB] dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Use Mobile Number
                </button>
              </div>

              {authMethod === 'email' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Email address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Mobile number</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+8801XXXXXXXXX"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date of birth</label>
                  <input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Referral code (optional)
                  </label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    placeholder="NXGXXXXXX"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Password (8+ characters)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                />
              </div>

              <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 pt-1">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#185ADB]"
                  />
                  <span>I accept the Terms and Conditions (one legitimate account per person).</span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptPrivacy}
                    onChange={(e) => setAcceptPrivacy(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#185ADB]"
                  />
                  <span>I accept the Privacy Policy and data protection guidelines.</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white font-medium text-sm transition-colors disabled:opacity-60"
              >
                {busy ? 'Creating account...' : 'Create Account'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Enter your registered email or mobile number to receive a 6-digit password reset code.
              </p>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Email or mobile number"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="flex-1 h-11 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 h-11 rounded-xl bg-[#185ADB] text-white text-sm font-medium"
                >
                  {busy ? 'Sending...' : 'Send Code'}
                </button>
              </div>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleReset} className="space-y-3.5">
              <input
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="6-digit reset code"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (8+ chars)"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#185ADB] text-white text-sm font-medium"
              >
                {busy ? 'Updating...' : 'Reset Password'}
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
