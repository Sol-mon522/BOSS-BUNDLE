import React, { useEffect, useState } from 'react';
import { Store, ArrowLeft, Smartphone, CreditCard, Wallet, X, CheckCircle2 } from 'lucide-react';
import { DataPackage, PaymentGatewayPublic, User } from '../types';
import { api, formatGHS } from '../lib/api';
import { PackageGrid } from '../components/PackageGrid';
import { SandboxPaymentModal } from '../components/Modals';

export const StorefrontPage: React.FC<{
  identifier: string;
  currentUser: User | null;
  onExit: () => void;
}> = ({ identifier, currentUser, onExit }) => {
  const [store, setStore] = useState<any>(null);
  const [packages, setPackages] = useState<DataPackage[]>([]);
  const [gateways, setGateways] = useState<PaymentGatewayPublic[]>([]);
  const [error, setError] = useState('');
  const [selectedPkg, setSelectedPkg] = useState<DataPackage | null>(null);
  const [phone, setPhone] = useState('');
  const [buyerEmail, setBuyerEmail] = useState(currentUser?.email || '');
  const [paymentMethod, setPaymentMethod] = useState(currentUser ? 'wallet' : 'paystack');
  const [loading, setLoading] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState('');
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [sandbox, setSandbox] = useState<{ open: boolean; ref: string; amount: number; provider: string }>({
    open: false,
    ref: '',
    amount: 0,
    provider: 'paystack',
  });

  useEffect(() => {
    api<any>(`/api/public/store/${encodeURIComponent(identifier)}`)
      .then((d) => {
        setStore(d.store);
        setPackages(d.packages);
        setGateways(d.paymentGateways);
        if (!currentUser && d.paymentGateways?.length > 0) {
          setPaymentMethod(d.paymentGateways[0].provider);
        }
      })
      .catch((err) => setError(err.message));
  }, [identifier]);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPkg) return;
    setLoading(true);
    try {
      const res = await api<any>(`/api/public/store/${encodeURIComponent(identifier)}/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          packageId: selectedPkg.id,
          beneficiaryPhone: phone,
          buyerEmail,
          paymentMethod,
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
        setCheckoutMsg(`${res.displayText} (Ref: ${res.reference})`);
        setSelectedPkg(null);
      } else if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      } else if (res.sandboxPrompt) {
        setSelectedPkg(null);
        setSandbox({ open: true, ref: res.reference, amount: Number(selectedPkg.price), provider: paymentMethod });
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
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
    <div className="min-h-screen bg-[#f4f6fb]">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex items-center justify-between">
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
              <h1 className="font-extrabold text-base text-slate-900">{store.storeName}</h1>
              <p className="text-[11px] text-slate-500">Powered by BOSS_BUNDLE • Code: {store.buyCode}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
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
            <button onClick={onExit} className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer">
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

        <PackageGrid packages={packages} onBuyNow={(p) => setSelectedPkg(p)} />
      </main>

      {selectedPkg && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#2563eb] to-[#4f46e5] p-5 text-white flex items-center justify-between">
              <div>
                <p className="text-xs text-white/80">{selectedPkg.network}</p>
                <h3 className="text-lg font-extrabold">{selectedPkg.label} — {formatGHS(selectedPkg.price)}</h3>
              </div>
              <button onClick={() => setSelectedPkg(null)} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCheckout} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Beneficiary Phone Number</label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="059xxxxxxx" className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm" />
                </div>
              </div>
              {paymentMethod !== 'wallet' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Your Email (for receipt)</label>
                  <input required type="email" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} placeholder="buyer@example.com" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
                </div>
              )}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-600">Payment Method</label>
                {currentUser && (
                  <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-xs cursor-pointer">
                    <span className="flex items-center gap-2"><input type="radio" checked={paymentMethod === 'wallet'} onChange={() => setPaymentMethod('wallet')} /><Wallet className="w-4 h-4 text-emerald-600" /> Wallet Balance</span>
                    <b>{formatGHS(currentUser.wallet_balance)}</b>
                  </label>
                )}
                {gateways.map((gw) => (
                  <label key={gw.provider} className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 text-xs cursor-pointer">
                    <span className="flex items-center gap-2"><input type="radio" checked={paymentMethod === gw.provider} onChange={() => setPaymentMethod(gw.provider)} /><CreditCard className="w-4 h-4 text-blue-600" /> {gw.display_name}</span>
                    <span className="text-slate-400">{gw.hasLiveKeys ? 'Live' : gw.mode}</span>
                  </label>
                ))}
              </div>
              <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer">
                {loading ? 'Processing...' : `Pay ${formatGHS(selectedPkg.price)}`}
              </button>
            </form>
          </div>
        </div>
      )}

      <SandboxPaymentModal
        open={sandbox.open}
        reference={sandbox.ref}
        amount={sandbox.amount}
        provider={sandbox.provider}
        onClose={() => setSandbox((s) => ({ ...s, open: false }))}
        onVerified={() => {
          setSandbox((s) => ({ ...s, open: false }));
          setCheckoutMsg(`Payment confirmed! Order status is tracked in your receipt & order history.`);
        }}
      />
    </div>
  );
};
