import React, { useEffect, useState } from 'react';
import { Store, ArrowLeft, Smartphone, CreditCard, Wallet, X, CheckCircle2, Loader2, Search } from 'lucide-react';
import { DataPackage, PaymentGatewayPublic, ThemeMode, User } from '../types';
import { api, formatGHS } from '../lib/api';
import { getThemeClasses } from '../lib/theme';
import { PackageGrid } from '../components/PackageGrid';
import { TopTickerBar } from '../components/TopTickerBar';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { OrderTrackerModal } from '../components/OrderTracker';

function inferStoreMomoNetwork(phone: string, pkgNetwork?: string): string {
  const digits = phone.replace(/\D/g, '');
  if (/^(020|050|23320|23350)/.test(digits)) return 'Telecel Cash';
  if (/^(026|027|056|057|23326|23327|23356|23357)/.test(digits)) return 'AT Money';
  if (/^(024|025|053|054|055|059|23324|23325|23353|23354|23355|23359)/.test(digits)) return 'MTN MoMo';
  if (pkgNetwork?.includes('TELECEL')) return 'Telecel Cash';
  if (pkgNetwork?.includes('AT')) return 'AT Money';
  return 'MTN MoMo';
}

export const StorefrontPage: React.FC<{
  identifier: string;
  currentUser: User | null;
  theme?: ThemeMode;
  onChangeTheme?: (t: ThemeMode) => void;
  tickerText?: string;
  whatsappUrl?: string;
  onExit: () => void;
}> = ({
  identifier,
  currentUser,
  theme = 'white',
  onChangeTheme,
  tickerText,
  whatsappUrl = 'https://wa.me/233536072060',
  onExit,
}) => {
  const [store, setStore] = useState<any>(null);
  const [packages, setPackages] = useState<DataPackage[]>([]);
  const [gateways, setGateways] = useState<PaymentGatewayPublic[]>([]);
  const [error, setError] = useState('');
  const [selectedPkg, setSelectedPkg] = useState<DataPackage | null>(null);
  const [phone, setPhone] = useState('');
  const [buyerEmail, setBuyerEmail] = useState(currentUser?.email || '');
  const [paymentMethod, setPaymentMethod] = useState('paystack');
  const [momoNetwork, setMomoNetwork] = useState('MTN MoMo');
  const [momoPhone, setMomoPhone] = useState('');
  const [momoTouched, setMomoTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [otp, setOtp] = useState('');
  const [submittingOtp, setSubmittingOtp] = useState(false);
  const [promptInfo, setPromptInfo] = useState<{ reference: string; text: string; requiresOtp?: boolean; authorizationUrl?: string } | null>(null);
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const tc = getThemeClasses(theme);

  useEffect(() => {
    api<any>(`/api/public/store/${encodeURIComponent(identifier)}`)
      .then((d) => {
        setStore(d.store);
        setPackages(d.packages);
        setGateways(d.paymentGateways);
      })
      .catch((err) => setError(err.message));
  }, [identifier]);

  useEffect(() => {
    if (!promptInfo?.reference) return;
    let active = true;
    const poll = async () => {
      try {
        const st = await api<any>(`/api/payments/status/${encodeURIComponent(promptInfo.reference)}`);
        if (!active) return;
        if (st.status === 'completed' && st.webhookVerified) {
          const first = st.orders?.[0];
          if (first?.status === 'Awaiting approval') {
            setCheckoutMsg(first.customer_notice || "Your number needs MTN approval, we'll deliver once approved.");
          } else if (first?.status === 'Failed' || first?.status === 'Refunded') {
            setCheckoutMsg(first.customer_notice || `Order ${first.order_code} could not be delivered and has been refunded via Paystack.`);
          } else {
            setCheckoutMsg(`Payment confirmed! Order ${first?.order_code || promptInfo.reference} sent to ${phone}.`);
          }
          setPromptInfo(null);
          setSelectedPkg(null);
          setPhone('');
          setMomoPhone('');
          setMomoTouched(false);
        } else if (st.status === 'failed') {
          setCheckoutError(st.failureReason || 'Mobile Money payment failed or was cancelled.');
          setPromptInfo(null);
        }
      } catch {
        // Keep polling
      }
    };
    const timer = setInterval(poll, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [promptInfo?.reference]);

  function handlePhoneChange(val: string) {
    setPhone(val);
    if (!momoTouched) {
      setMomoPhone(val);
      setMomoNetwork(inferStoreMomoNetwork(val, selectedPkg?.network));
    }
  }

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPkg) return;
    setLoading(true);
    setCheckoutError('');
    try {
      const res = await api<any>(`/api/public/store/${encodeURIComponent(identifier)}/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          packageId: selectedPkg.id,
          beneficiaryPhone: phone,
          buyerEmail,
          paymentMethod,
          directMomo: paymentMethod === 'paystack',
          momoNetwork,
          momoPhone: (momoPhone || phone).trim(),
        }),
      });
      if (res.paid) {
        if (res.order?.status === 'Awaiting approval') {
          setCheckoutMsg(
            res.order.customer_notice ||
              "Your number needs MTN approval, we'll deliver once approved."
          );
        } else {
          setCheckoutMsg(`Order ${res.order.order_code} placed! ${selectedPkg.network} ${selectedPkg.label} will be delivered to ${phone}.`);
        }
        setSelectedPkg(null);
        setPhone('');
      } else if (res.awaitingWebhook) {
        setPromptInfo({
          reference: res.reference,
          text: res.displayText,
          requiresOtp: Boolean(res.requiresOtp),
          authorizationUrl: res.authorizationUrl || '',
        });
      } else if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      }
    } catch (err: any) {
      setCheckoutError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!promptInfo?.reference || !otp.trim()) return;
    setSubmittingOtp(true);
    setCheckoutError('');
    try {
      const res = await api<any>('/api/payments/paystack/submit-otp', {
        method: 'POST',
        body: JSON.stringify({ reference: promptInfo.reference, otp }),
      });
      setPromptInfo({
        ...promptInfo,
        requiresOtp: false,
        text: res.displayText || 'OTP submitted! Approve the prompt on your phone.',
      });
      setOtp('');
    } catch (err: any) {
      setCheckoutError(err.message);
    } finally {
      setSubmittingOtp(false);
    }
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-4">
          <h2 className="text-xl font-extrabold text-slate-900">Store Unavailable</h2>
          <p className="text-sm text-slate-500">{error}</p>
          <button onClick={onExit} className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer">
            Back to BOSS_BUNDLE
          </button>
        </div>
      </div>
    );
  }

  if (!store) {
    return <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center text-sm text-slate-500">Loading storefront...</div>;
  }

  return (
    <div className={`min-h-screen transition-colors duration-200 ${tc.pageBg}`}>
      <TopTickerBar text={tickerText} onOpenUpdatesUrl={whatsappUrl} />

      <header className={`border-b sticky top-0 z-30 backdrop-blur-xs ${tc.headerBg}`}>
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            {store.logoUrl ? (
              <img src={store.logoUrl} alt={store.storeName} className="w-10 h-10 rounded-xl object-cover border border-slate-200" />
            ) : (
              <div
                className="w-10 h-10 rounded-xl text-white flex items-center justify-center font-black"
                style={{ backgroundColor: store.accentColor || '#2563eb' }}
              >
                <Store className="w-5 h-5" />
              </div>
            )}
            <div>
              <h1 className="font-extrabold text-base">{store.storeName}</h1>
              <p className={`text-[11px] ${tc.mutedText}`}>Powered by BOSS_BUNDLE • Code: {store.buyCode}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onChangeTheme && <ThemeSwitcher theme={theme} onChange={onChangeTheme} compact />}
            <button
              type="button"
              onClick={() => setTrackerOpen(true)}
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" /> Track Order
            </button>
            {store.supportWhatsapp && (
              <a
                href={store.supportWhatsapp.startsWith('http') ? store.supportWhatsapp : `https://wa.me/${store.supportWhatsapp.replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                WhatsApp Support
              </a>
            )}
            <button onClick={onExit} className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${tc.inputBg}`}>
              <ArrowLeft className="w-3.5 h-3.5" /> BOSS_BUNDLE Home
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {checkoutMsg && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{checkoutMsg}</span>
          </div>
        )}

        {store.announcement && showAnnouncement && (
          <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex items-center justify-between gap-3">
            <div>
              <b className="uppercase text-[10px] tracking-wider text-indigo-600 block mb-0.5">Shop Announcement</b>
              <span>{store.announcement}</span>
            </div>
            <button onClick={() => setShowAnnouncement(false)} className="p-1 text-indigo-500 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
        )}

        <div
          className="rounded-2xl p-6 text-white shadow-md flex flex-wrap items-center justify-between gap-4"
          style={{
            background: `linear-gradient(135deg, #2563eb 0%, ${store.accentColor || '#4f46e5'} 65%, #7c3aed 100%)`,
          }}
        >
          <div>
            <h2 className="text-2xl font-extrabold">{store.storeName}</h2>
            <p className="text-sm text-white/85 mt-1">{store.tagline}</p>
          </div>
          {store.whatsappCommunityLink && (
            <a
              href={store.whatsappCommunityLink}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold"
            >
              Join Shop WhatsApp Group
            </a>
          )}
        </div>

        <PackageGrid packages={packages} theme={theme} darkMode={tc.isDark} onBuyNow={(p) => setSelectedPkg(p)} />
      </main>

      <OrderTrackerModal
        open={trackerOpen}
        theme={theme}
        isAuthenticated={Boolean(currentUser)}
        onClose={() => setTrackerOpen(false)}
      />

      {selectedPkg && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#2563eb] to-[#4f46e5] p-5 text-white flex items-center justify-between">
              <div>
                <p className="text-xs text-white/80">{selectedPkg.network} • Instant MoMo Checkout</p>
                <h3 className="text-lg font-extrabold">{selectedPkg.label} — {formatGHS(selectedPkg.price)}</h3>
              </div>
              <button onClick={() => { setPromptInfo(null); setCheckoutError(''); setSelectedPkg(null); }} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            {promptInfo ? (
              <div className="p-6 space-y-4">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-sm">
                  <div className="flex items-center gap-2 font-bold text-emerald-900">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                    <span>Waiting for Mobile Money Approval</span>
                  </div>
                  <p className="text-xs text-emerald-800">{promptInfo.text}</p>
                  <div className="text-xs text-slate-700">Reference: <b className="font-mono">{promptInfo.reference}</b></div>
                </div>
                {promptInfo.requiresOtp && (
                  <form onSubmit={handleOtpSubmit} className="flex gap-2">
                    <input required value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="Enter MoMo OTP" className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                    <button type="submit" disabled={submittingOtp} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer">
                      {submittingOtp ? 'Sending...' : 'Submit OTP'}
                    </button>
                  </form>
                )}
                {checkoutError && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{checkoutError}</div>}
              </div>
            ) : (
              <form onSubmit={handleCheckout} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Recipient Phone Number</label>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input required type="tel" value={phone} onChange={(e) => handlePhoneChange(e.target.value)} placeholder="059xxxxxxx" className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm" />
                  </div>
                </div>
                {paymentMethod === 'paystack' && (
                  <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2 text-xs">
                    <div className="font-bold text-slate-800">Paystack Ghana Mobile Money</div>
                    <div className="grid grid-cols-2 gap-2">
                      <select value={momoNetwork} onChange={(e) => setMomoNetwork(e.target.value)} className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white">
                        <option value="MTN MoMo">MTN MoMo</option>
                        <option value="Telecel Cash">Telecel Cash</option>
                        <option value="AT Money">AirtelTigo Money</option>
                      </select>
                      <input
                        required
                        type="tel"
                        value={momoPhone}
                        onChange={(e) => { setMomoTouched(true); setMomoPhone(e.target.value); }}
                        placeholder="Paying MoMo number"
                        className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  </div>
                )}
                {paymentMethod !== 'wallet' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Email (optional, for receipt)</label>
                    <input type="email" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} placeholder="buyer@example.com" className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs" />
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-600">Payment Method</label>
                  <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-xs cursor-pointer">
                    <span className="flex items-center gap-2"><input type="radio" checked={paymentMethod === 'paystack'} onChange={() => setPaymentMethod('paystack')} /><CreditCard className="w-4 h-4 text-blue-600" /> Paystack Mobile Money</span>
                    <span className="text-blue-600 font-bold">Instant Prompt</span>
                  </label>
                  {gateways.filter((g) => g.provider !== 'paystack').map((gw) => (
                    <label key={gw.provider} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-xs cursor-pointer">
                      <span className="flex items-center gap-2"><input type="radio" checked={paymentMethod === gw.provider} onChange={() => setPaymentMethod(gw.provider)} /><CreditCard className="w-4 h-4 text-blue-600" /> {gw.display_name}</span>
                    </label>
                  ))}
                  {currentUser && Number(currentUser.wallet_balance) > 0 && (
                    <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-xs cursor-pointer">
                      <span className="flex items-center gap-2"><input type="radio" checked={paymentMethod === 'wallet'} onChange={() => setPaymentMethod('wallet')} /><Wallet className="w-4 h-4 text-emerald-600" /> Optional Wallet Balance</span>
                      <b>{formatGHS(currentUser.wallet_balance)}</b>
                    </label>
                  )}
                </div>
                {checkoutError && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{checkoutError}</div>}
                <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer disabled:opacity-60">
                  {loading ? 'Sending MoMo Prompt...' : `Pay ${formatGHS(selectedPkg.price)} via MoMo`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
