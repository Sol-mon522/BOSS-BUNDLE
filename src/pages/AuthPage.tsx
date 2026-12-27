import React, { useState } from 'react';
import { Shield, Wifi, ArrowRight, UserPlus, LogIn, Store, User as UserIcon, KeyRound, MessageCircle, Search } from 'lucide-react';
import { api, setToken } from '../lib/api';
import { ThemeMode, User } from '../types';
import { getThemeClasses } from '../lib/theme';
import { TopTickerBar } from '../components/TopTickerBar';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { OrderTrackerModal } from '../components/OrderTracker';

interface AuthPageProps {
  onAuthenticated: (user: User) => void;
  onGoAdmin: () => void;
  onBackToWelcome?: () => void;
  initialMode?: 'login' | 'register';
  initialAccountType?: 'user' | 'agent';
  referralCode?: string;
  whatsappUrl?: string;
  whatsappPhone?: string;
  tickerText?: string;
  theme?: ThemeMode;
  onChangeTheme?: (t: ThemeMode) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  onAuthenticated,
  onGoAdmin,
  onBackToWelcome,
  initialMode = 'login',
  initialAccountType = 'user',
  referralCode = '',
  whatsappUrl = 'https://wa.me/233536072060',
  whatsappPhone = '0536072060',
  tickerText,
  theme = 'white',
  onChangeTheme,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [accountType, setAccountType] = useState<'user' | 'agent'>(initialAccountType);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [requestedStoreName, setRequestedStoreName] = useState('');
  const [refCode, setRefCode] = useState(referralCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [trackerOpen, setTrackerOpen] = useState(false);
  const tc = getThemeClasses(theme);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (mode === 'login') {
        const res = await api<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await api<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            firstName,
            lastName,
            username,
            email,
            phone,
            password,
            referralCode: refCode,
            accountType,
            businessName,
            requestedStoreName,
          }),
        });
        setToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-200 ${tc.pageBg}`}>
      <TopTickerBar text={tickerText} onOpenUpdatesUrl={whatsappUrl} />

      <div className="flex-1 flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md mb-4 flex flex-wrap items-center justify-between gap-2">
          {onChangeTheme ? <ThemeSwitcher theme={theme} onChange={onChangeTheme} /> : <span />}
          <button
            type="button"
            onClick={() => setTrackerOpen(true)}
            className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Search className="w-3.5 h-3.5" />
            Track Any Order
          </button>
        </div>

        <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#2563eb] to-[#6366f1] flex items-center justify-center text-white font-black text-lg shadow-lg">
            BB
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight">BOSS_BUNDLE</h1>
            <p className={`text-xs font-medium ${tc.mutedText}`}>Fast Data Bundles &amp; Agent Storefront Platform</p>
          </div>
        </div>

        <div className="bg-white text-slate-900 rounded-3xl shadow-xl border border-slate-200/80 overflow-hidden">
          <div className="grid grid-cols-2 border-b border-slate-100 bg-slate-50/70 p-1.5 gap-1.5">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                mode === 'login' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LogIn className="w-4 h-4" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                mode === 'register' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {mode === 'register' && (
              <>
                {/* Account Type Selector: Non-Agent vs Register as Agent */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5">Choose Account Type</label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setAccountType('user')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        accountType === 'user'
                          ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                          : 'border-slate-200 hover:border-slate-300 text-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs">
                        <UserIcon className="w-3.5 h-3.5 text-blue-600" />
                        Non-Agent
                      </div>
                      <p className="text-[11px] opacity-75 mt-0.5">Buy bundles only</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAccountType('agent')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        accountType === 'agent'
                          ? 'border-purple-600 bg-purple-50/70 text-purple-900'
                          : 'border-slate-200 hover:border-slate-300 text-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs">
                        <Store className="w-3.5 h-3.5 text-purple-600" />
                        Register as Agent
                      </div>
                      <p className="text-[11px] opacity-75 mt-0.5">Create store & resell</p>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">First Name</label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Last Name</label>
                    <input
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Username</label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. wrldboss"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="020xxxxxxx"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {accountType === 'agent' && (
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-purple-50/60 border border-purple-100">
                    <div>
                      <label className="block text-xs font-semibold text-purple-900 mb-1">Business Name</label>
                      <input
                        type="text"
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="e.g. Boss Data Hub"
                        className="w-full px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-purple-900 mb-1">Preferred Store Name</label>
                      <input
                        type="text"
                        value={requestedStoreName}
                        onChange={(e) => setRequestedStoreName(e.target.value)}
                        placeholder="e.g. Boss_Store"
                        className="w-full px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                    <p className="col-span-2 text-[11px] text-purple-700">
                      To register as an Agent, enter a Referral Code given to you by an existing Agent. Store access is approved by Super Admin.
                    </p>
                    <div className="col-span-2">
                      <label className="block text-xs font-bold text-purple-900 mb-1">
                        Agent Referral Code (Required — from an existing Agent) *
                      </label>
                      <div className="relative">
                        <KeyRound className="w-3.5 h-3.5 text-purple-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required={accountType === 'agent'}
                          value={refCode}
                          onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                          placeholder="e.g. BB-AG-XXXXXX"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-purple-300 bg-white text-xs font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {mode === 'login' ? 'Email or Username' : 'Email Address'}
              </label>
              <input
                type={mode === 'login' ? 'text' : 'email'}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {mode === 'register' && accountType === 'user' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Referral Code (Optional)</label>
                <input
                  type="text"
                  value={refCode}
                  onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                  placeholder="Enter agent referral code (optional)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">{error}</div>}

            <button
              type="submit"
              disabled={loading}
              className={`w-full py-3 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-60 ${
                mode === 'register' && accountType === 'agent'
                  ? 'bg-gradient-to-r from-[#7c3aed] to-[#2563eb]'
                  : 'bg-gradient-to-r from-[#2563eb] to-[#4f46e5]'
              }`}
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign In to BOSS_BUNDLE'
                : accountType === 'agent'
                ? 'Register as Agent'
                : 'Create Non-Agent Account'}
              <ArrowRight className="w-4 h-4" />
            </button>

            {mode === 'login' && (
              <div className="p-3.5 rounded-2xl border border-purple-200 bg-purple-50/70 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-purple-900">
                  <Store className="w-4 h-4 text-purple-600" />
                  <span>Want to Register as an Agent?</span>
                </div>
                <p className="text-[11px] text-purple-800">
                  Enter the referral code given to you by an existing Agent to create your Agent account.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={refCode}
                    onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                    placeholder="Agent Referral Code (e.g. BB-AG-...)"
                    className="flex-1 px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!refCode.trim()) {
                        setError('Enter the Agent Referral Code given to you by an old Agent first.');
                        return;
                      }
                      setMode('register');
                      setAccountType('agent');
                      setError('');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs whitespace-nowrap cursor-pointer"
                  >
                    Join as Agent
                  </button>
                </div>
              </div>
            )}

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-xs flex items-center justify-center gap-2 transition"
            >
              <MessageCircle className="w-4 h-4 text-emerald-600" />
              <span>Join WhatsApp Updates Channel ({whatsappPhone})</span>
            </a>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <Wifi className="w-3.5 h-3.5 text-blue-600" />
                MTN • Telecel • AT
              </span>
              <span className="flex items-center gap-1">
                <Store className="w-3.5 h-3.5 text-emerald-600" />
                Agent & Buyer Portal
              </span>
            </div>
          </form>
        </div>

        <div className="mt-5 flex items-center justify-center gap-3">
          {onBackToWelcome && (
            <button
              type="button"
              onClick={onBackToWelcome}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-xs transition cursor-pointer"
            >
              ← Back to Welcome
            </button>
          )}
          <button
            type="button"
            onClick={onGoAdmin}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-amber-400" />
            Super Admin Portal (/admin)
          </button>
        </div>
      </div>
      </div>

      <OrderTrackerModal
        open={trackerOpen}
        theme={theme}
        onClose={() => setTrackerOpen(false)}
      />
    </div>
  );
};
