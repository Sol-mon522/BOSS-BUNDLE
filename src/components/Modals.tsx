import React, { useEffect, useState } from 'react';
import { X, Wallet, CreditCard, ShieldCheck, Send, ShoppingCart, Trash2, CheckCircle2, Smartphone, Loader2 } from 'lucide-react';
import { DataPackage, PaymentGatewayPublic, User } from '../types';
import { api, formatGHS } from '../lib/api';

interface SandboxPaymentModalProps {
  open: boolean;
  reference: string;
  amount: number;
  provider: string;
  onClose: () => void;
  onVerified: () => void;
}

export const SandboxPaymentModal: React.FC<SandboxPaymentModalProps> = ({
  open,
  reference,
  amount,
  provider,
  onClose,
  onVerified,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleConfirm() {
    setLoading(true);
    setError('');
    try {
      await api('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({ reference }),
      });
      onVerified();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-[#09a5db] to-[#2563eb] p-5 text-white flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider font-semibold text-white/80">
              {provider.toUpperCase()} Sandbox Checkout
            </p>
            <h3 className="text-xl font-extrabold mt-0.5">{formatGHS(amount)}</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1 text-slate-600">
            <div className="flex justify-between">
              <span>Merchant</span>
              <span className="font-bold text-slate-800">BOSS_BUNDLE</span>
            </div>
            <div className="flex justify-between">
              <span>Reference</span>
              <span className="font-mono font-semibold text-slate-800">{reference}</span>
            </div>
            <div className="flex justify-between">
              <span>Environment</span>
              <span className="font-semibold text-emerald-600">Sandbox Test Mode</span>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            No live API Secret Key is active yet, so BOSS_BUNDLE is running in instant Sandbox Payment mode.
            Once the Super Admin connects live Paystack/Flutterwave keys in the Admin API Hub, real gateway checkout opens automatically.
          </p>

          {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleConfirm}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? 'Verifying...' : 'Complete Test Payment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface BuyModalProps {
  pkg: DataPackage | null;
  user: User;
  gateways: PaymentGatewayPublic[];
  onClose: () => void;
  onSuccess: (msg: string) => void;
  onLaunchSandbox: (ref: string, amount: number, provider: string) => void;
}

function inferMomoNetwork(phone: string, pkgNetwork?: string): string {
  const digits = phone.replace(/\D/g, '');
  if (/^(020|050|23320|23350)/.test(digits)) return 'Telecel Cash';
  if (/^(026|027|056|057|23326|23327|23356|23357)/.test(digits)) return 'AT Money';
  if (/^(024|025|053|054|055|059|23324|23325|23353|23354|23355|23359)/.test(digits)) return 'MTN MoMo';
  if (pkgNetwork?.includes('TELECEL')) return 'Telecel Cash';
  if (pkgNetwork?.includes('AT')) return 'AT Money';
  return 'MTN MoMo';
}

function summarizeOrderOutcome(orders: any[], fallbackMsg: string): { msg: string; error?: boolean } {
  if (!orders || orders.length === 0) return { msg: fallbackMsg };
  const awaiting = orders.find((o: any) => o.status === 'Awaiting approval');
  if (awaiting) {
    return {
      msg:
        awaiting.customer_notice ||
        "Your number needs MTN approval, we'll deliver once approved.",
    };
  }
  const failed = orders.find((o: any) => o.status === 'Failed' || o.status === 'Refunded');
  if (failed) {
    return {
      msg:
        failed.customer_notice ||
        `Order ${failed.order_code} could not be delivered and has been refunded via Paystack.`,
      error: true,
    };
  }
  return { msg: fallbackMsg };
}

export const BuyBundleModal: React.FC<BuyModalProps> = ({
  pkg,
  user,
  gateways,
  onClose,
  onSuccess,
  onLaunchSandbox,
}) => {
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('paystack');
  const [momoNetwork, setMomoNetwork] = useState('MTN MoMo');
  const [momoPhone, setMomoPhone] = useState('');
  const [momoTouched, setMomoTouched] = useState(false);
  const [showOptionalWallet, setShowOptionalWallet] = useState(false);
  const [otp, setOtp] = useState('');
  const [submittingOtp, setSubmittingOtp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [promptInfo, setPromptInfo] = useState<{ reference: string; text: string; requiresOtp?: boolean; authorizationUrl?: string } | null>(null);

  useEffect(() => {
    if (pkg) {
      setMomoNetwork(inferMomoNetwork(phone, pkg.network));
    }
  }, [pkg]);

  useEffect(() => {
    if (!promptInfo?.reference) return;
    let active = true;
    const poll = async () => {
      try {
        const st = await api<any>(`/api/payments/status/${encodeURIComponent(promptInfo.reference)}`);
        if (!active) return;
        if (st.status === 'completed' && st.webhookVerified) {
          const outcome = summarizeOrderOutcome(
            st.orders || [],
            `Payment confirmed! Order ${st.orders?.[0]?.order_code || ''} dispatched for ${phone}.`
          );
          setPromptInfo(null);
          onSuccess(outcome.msg);
          onClose();
        } else if (st.status === 'failed') {
          setError(st.failureReason || 'Mobile Money payment failed or was cancelled.');
          setPromptInfo(null);
        }
      } catch {
        // Keep polling while awaiting webhook
      }
    };
    const timer = setInterval(poll, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [promptInfo?.reference]);

  if (!pkg) return null;

  function handlePhoneChange(val: string) {
    setPhone(val);
    if (!momoTouched) {
      setMomoPhone(val);
      setMomoNetwork(inferMomoNetwork(val, pkg?.network));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pkg) return;
    setLoading(true);
    setError('');
    const payingNumber = (momoPhone || phone).trim();
    try {
      const res = await api<any>('/api/orders/purchase', {
        method: 'POST',
        body: JSON.stringify({
          items: [{ packageId: pkg.id, beneficiaryPhone: phone }],
          paymentMethod,
          directMomo: paymentMethod === 'paystack',
          momoNetwork,
          momoPhone: payingNumber,
        }),
      });

      if (res.paid) {
        const outcome = summarizeOrderOutcome(
          res.orders || [],
          `Order placed! ${pkg.network} ${pkg.label} for ${phone}.`
        );
        onSuccess(outcome.msg);
        onClose();
        return;
      }

      if (res.awaitingWebhook) {
        setPromptInfo({
          reference: res.reference,
          text: res.displayText,
          requiresOtp: Boolean(res.requiresOtp),
          authorizationUrl: res.authorizationUrl || '',
        });
        return;
      }

      if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
        return;
      }

      if (res.sandboxPrompt) {
        onClose();
        onLaunchSandbox(res.reference, Number(pkg.price), paymentMethod);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!promptInfo?.reference || !otp.trim()) return;
    setSubmittingOtp(true);
    setError('');
    try {
      const res = await api<any>('/api/payments/paystack/submit-otp', {
        method: 'POST',
        body: JSON.stringify({ reference: promptInfo.reference, otp }),
      });
      setPromptInfo({
        ...promptInfo,
        requiresOtp: false,
        text: res.displayText || 'OTP submitted! Approve the final MoMo prompt on your phone.',
      });
      setOtp('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmittingOtp(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-[#2563eb] to-[#4f46e5] p-5 text-white flex items-center justify-between">
          <div>
            <p className="text-xs text-white/80 font-medium">{pkg.network} • Pay Per Order</p>
            <h3 className="text-lg font-extrabold">
              Buy {pkg.label} — {formatGHS(pkg.price)}
            </h3>
          </div>
          <button onClick={() => { setPromptInfo(null); setError(''); onClose(); }} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {promptInfo ? (
          <div className="p-6 space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2 font-bold text-emerald-900">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                <span>Waiting for Mobile Money Confirmation</span>
              </div>
              <p className="text-xs text-emerald-800">{promptInfo.text}</p>
              <div className="text-xs text-slate-700">
                Order Reference: <b className="font-mono">{promptInfo.reference}</b>
              </div>
              <div className="text-[11px] text-emerald-700 font-medium">
                As soon as Paystack confirms payment via webhook, your bundle is automatically sent via OrderMart.
              </div>
            </div>

            {promptInfo.requiresOtp && (
              <form onSubmit={handleOtpSubmit} className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">Enter MoMo OTP from SMS</label>
                <div className="flex gap-2">
                  <input
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="Enter OTP code"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={submittingOtp}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {submittingOtp ? 'Sending...' : 'Submit OTP'}
                  </button>
                </div>
              </form>
            )}

            {promptInfo.authorizationUrl && (
              <a
                href={promptInfo.authorizationUrl}
                target="_blank"
                rel="noreferrer"
                className="block w-full text-center py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs"
              >
                Open Paystack Authorization Page
              </a>
            )}

            {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  const st = await api<any>(`/api/payments/status/${encodeURIComponent(promptInfo.reference)}`);
                  if (st.status === 'completed' && st.webhookVerified) {
                    const outcome = summarizeOrderOutcome(
                      st.orders || [],
                      `Payment confirmed & order dispatched (${promptInfo.reference})!`
                    );
                    setPromptInfo(null);
                    onSuccess(outcome.msg);
                    onClose();
                  } else if (st.status === 'failed') {
                    setError(st.failureReason || 'Payment failed on Paystack.');
                    setPromptInfo(null);
                  } else {
                    setError('Still awaiting Paystack webhook confirmation. Please approve the prompt on your phone.');
                  }
                } catch (err: any) {
                  setError(err.message);
                }
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm cursor-pointer"
            >
              Check Payment Status
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Recipient Phone Number (receives data)
              </label>
              <div className="relative">
                <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  placeholder="e.g. 0593469928"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {paymentMethod === 'paystack' && (
              <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-blue-600" />
                    Paystack Mobile Money Prompt
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-bold text-[10px]">
                    Instant Prompt
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">MoMo Network</label>
                    <select
                      value={momoNetwork}
                      onChange={(e) => setMomoNetwork(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 font-medium"
                    >
                      <option value="MTN MoMo">MTN MoMo</option>
                      <option value="Telecel Cash">Telecel Cash</option>
                      <option value="AT Money">AirtelTigo Money</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Paying MoMo Number</label>
                    <input
                      type="tel"
                      required
                      value={momoPhone}
                      onChange={(e) => {
                        setMomoTouched(true);
                        setMomoPhone(e.target.value);
                      }}
                      placeholder="024xxxxxxx"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setShowOptionalWallet((v) => !v)}
                className="text-[11px] font-semibold text-slate-500 hover:text-blue-600 cursor-pointer"
              >
                {showOptionalWallet ? 'Hide other payment options' : 'Other payment options (optional wallet / other gateways)'}
              </button>

              {showOptionalWallet && (
                <div className="space-y-2 pt-1">
                  <label className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer ${paymentMethod === 'paystack' ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200'}`}>
                    <div className="flex items-center gap-2">
                      <input type="radio" name="payMethod" checked={paymentMethod === 'paystack'} onChange={() => setPaymentMethod('paystack')} />
                      <CreditCard className="w-4 h-4 text-blue-600" />
                      <span className="text-xs font-semibold text-slate-800">Paystack Mobile Money (Direct)</span>
                    </div>
                  </label>

                  {gateways
                    .filter((gw) => gw.provider !== 'paystack')
                    .map((gw) => (
                      <label key={gw.provider} className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer ${paymentMethod === gw.provider ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200'}`}>
                        <div className="flex items-center gap-2">
                          <input type="radio" name="payMethod" checked={paymentMethod === gw.provider} onChange={() => setPaymentMethod(gw.provider)} />
                          <CreditCard className="w-4 h-4 text-blue-600" />
                          <span className="text-xs font-semibold text-slate-800">{gw.display_name}</span>
                        </div>
                      </label>
                    ))}

                  <label className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer ${paymentMethod === 'wallet' ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200'}`}>
                    <div className="flex items-center gap-2">
                      <input type="radio" name="payMethod" checked={paymentMethod === 'wallet'} onChange={() => setPaymentMethod('wallet')} />
                      <Wallet className="w-4 h-4 text-emerald-600" />
                      <span className="text-xs font-semibold text-slate-800">Optional Wallet Balance</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600">{formatGHS(user.wallet_balance)}</span>
                  </label>
                </div>
              )}
            </div>

            {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-sm transition cursor-pointer disabled:opacity-60"
            >
              {loading
                ? 'Sending Payment Prompt...'
                : paymentMethod === 'wallet'
                  ? `Pay ${formatGHS(pkg.price)} from Wallet`
                  : `Pay ${formatGHS(pkg.price)} via Mobile Money`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

interface AddFundsModalProps {
  open: boolean;
  gateways: PaymentGatewayPublic[];
  onClose: () => void;
  onSuccess: (msg: string) => void;
  onLaunchSandbox: (ref: string, amount: number, provider: string) => void;
}

export const AddFundsModal: React.FC<AddFundsModalProps> = ({
  open,
  gateways,
  onClose,
  onSuccess,
  onLaunchSandbox,
}) => {
  const [amount, setAmount] = useState('20');
  const [provider, setProvider] = useState(gateways[0]?.provider || 'paystack');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleTopup(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await api<any>('/api/wallet/topup/init', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(amount), provider }),
      });

      if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
        return;
      }
      if (res.sandboxPrompt) {
        onClose();
        onLaunchSandbox(res.reference, Number(amount), provider);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-[#2563eb] to-[#1d4ed8] p-5 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Wallet className="w-5 h-5" />
            <h3 className="text-lg font-extrabold">Add Funds to Wallet</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleTopup} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Amount (GHS)</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-base font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex gap-2 mt-2">
                {['10', '20', '50', '100', '200'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    ₵{preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Payment Platform</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {gateways.map((gw) => (
                  <option key={gw.provider} value={gw.provider}>
                    {gw.display_name} ({gw.hasLiveKeys ? 'Live' : gw.mode})
                  </option>
                ))}
              </select>
            </div>

            {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer disabled:opacity-60"
            >
              {loading ? 'Connecting...' : `Proceed to Pay ${formatGHS(amount)}`}
            </button>
          </form>
      </div>
    </div>
  );
};

interface SendClaimModalProps {
  open: boolean;
  walletBalance: number;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export const SendClaimModal: React.FC<SendClaimModalProps> = ({
  open,
  walletBalance,
  onClose,
  onSuccess,
}) => {
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await api<any>('/api/wallet/transfer', {
        method: 'POST',
        body: JSON.stringify({ recipientIdentifier: recipient, amount: Number(amount) }),
      });
      onSuccess(`Transferred ${formatGHS(amount)} successfully! Ref: ${res.reference}`);
      setRecipient('');
      setAmount('');
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-[#7c3aed] to-[#6d28d9] p-5 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Send className="w-5 h-5" />
            <h3 className="text-lg font-extrabold">Send & Claim Wallet Funds</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleTransfer} className="p-6 space-y-4">
          <div className="text-xs text-slate-600 bg-purple-50 border border-purple-100 rounded-xl p-3 flex justify-between">
            <span>Available Wallet Balance</span>
            <b className="text-purple-700">{formatGHS(walletBalance)}</b>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Recipient Email or Username
            </label>
            <input
              type="text"
              required
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="e.g. friend@gmail.com or username"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Amount (GHS)</label>
            <input
              type="number"
              min="1"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>

          {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Sending...' : 'Send Funds Now'}
          </button>
        </form>
      </div>
    </div>
  );
};

export interface CartItem {
  id: string;
  pkg: DataPackage;
  phone: string;
}

interface CartModalProps {
  open: boolean;
  items: CartItem[];
  walletBalance: number;
  onUpdatePhone: (id: string, phone: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export const CartModal: React.FC<CartModalProps> = ({
  open,
  items,
  walletBalance,
  onUpdatePhone,
  onRemove,
  onClear,
  onClose,
  onSuccess,
}) => {
  const [paymentMethod, setPaymentMethod] = useState('paystack');
  const [momoNetwork, setMomoNetwork] = useState('MTN MoMo');
  const [momoPhone, setMomoPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [promptInfo, setPromptInfo] = useState<{ reference: string; text: string } | null>(null);

  useEffect(() => {
    if (!promptInfo?.reference) return;
    let active = true;
    const poll = async () => {
      try {
        const st = await api<any>(`/api/payments/status/${encodeURIComponent(promptInfo.reference)}`);
        if (!active) return;
        if (st.status === 'completed' && st.webhookVerified) {
          onClear();
          const outcome = summarizeOrderOutcome(
            st.orders || [],
            `Payment confirmed! ${items.length} bundle order(s) submitted.`
          );
          setPromptInfo(null);
          onSuccess(outcome.msg);
          onClose();
        } else if (st.status === 'failed') {
          setError(st.failureReason || 'Mobile Money payment failed.');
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

  if (!open) return null;

  const total = items.reduce((sum, i) => sum + Number(i.pkg.price), 0);
  const effectiveMomoPhone = (momoPhone || items[0]?.phone || '').trim();

  async function handleCheckout() {
    setLoading(true);
    setError('');
    try {
      const res = await api<any>('/api/orders/purchase', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod,
          directMomo: paymentMethod === 'paystack',
          momoNetwork,
          momoPhone: effectiveMomoPhone,
          items: items.map((i) => ({ packageId: i.pkg.id, beneficiaryPhone: i.phone })),
        }),
      });
      if (res.paid) {
        onClear();
        const outcome = summarizeOrderOutcome(
          res.orders || [],
          `Checkout complete! ${items.length} bundle order(s) submitted.`
        );
        onSuccess(outcome.msg);
        onClose();
      } else if (res.awaitingWebhook) {
        setPromptInfo({ reference: res.reference, text: res.displayText });
      } else if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-[#2563eb] to-[#4f46e5] p-5 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingCart className="w-5 h-5" />
            <h3 className="text-lg font-extrabold">Your Bundle Cart ({items.length})</h3>
          </div>
          <button onClick={() => { setPromptInfo(null); onClose(); }} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {promptInfo ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-sm">
                <div className="flex items-center gap-2 font-bold text-emerald-900">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span>Waiting for Paystack MoMo Confirmation</span>
                </div>
                <p className="text-xs text-emerald-800">{promptInfo.text}</p>
                <div className="text-xs text-slate-700">
                  Reference: <b className="font-mono">{promptInfo.reference}</b>
                </div>
              </div>
              {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}
            </div>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-6">Your cart is empty. Click + on any bundle card to add items.</p>
          ) : (
            <>
              <div className="space-y-3">
                {items.map((item) => (
                  <div key={item.id} className="p-3 rounded-xl border border-slate-200 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-blue-600">{item.pkg.network}</div>
                      <div className="font-bold text-sm text-slate-800">
                        {item.pkg.label} — {formatGHS(item.pkg.price)}
                      </div>
                      <input
                        type="tel"
                        value={item.phone}
                        onChange={(e) => onUpdatePhone(item.id, e.target.value)}
                        placeholder="Recipient phone (e.g. 059...)"
                        className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <button onClick={() => onRemove(item.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span>Pay with Mobile Money (Paystack)</span>
                  <label className="flex items-center gap-1.5 font-normal cursor-pointer">
                    <input
                      type="radio"
                      name="cartPayMethod"
                      checked={paymentMethod === 'paystack'}
                      onChange={() => setPaymentMethod('paystack')}
                    />
                    MoMo Prompt
                  </label>
                </div>
                {paymentMethod === 'paystack' && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={momoNetwork}
                      onChange={(e) => setMomoNetwork(e.target.value)}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="MTN MoMo">MTN MoMo</option>
                      <option value="Telecel Cash">Telecel Cash</option>
                      <option value="AT Money">AirtelTigo Money</option>
                    </select>
                    <input
                      type="tel"
                      value={momoPhone}
                      onChange={(e) => setMomoPhone(e.target.value)}
                      placeholder={items[0]?.phone || 'MoMo number'}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                )}
                {walletBalance > 0 && (
                  <label className="flex items-center justify-between pt-1 border-t border-blue-100 cursor-pointer">
                    <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                      <input
                        type="radio"
                        name="cartPayMethod"
                        checked={paymentMethod === 'wallet'}
                        onChange={() => setPaymentMethod('wallet')}
                      />
                      Use Optional Wallet Balance
                    </span>
                    <b className="text-emerald-700">{formatGHS(walletBalance)}</b>
                  </label>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 p-3.5 flex items-center justify-between text-sm">
                <span className="text-slate-600">Total</span>
                <span className="font-extrabold text-slate-900 text-base">{formatGHS(total)}</span>
              </div>

              {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

              <button
                type="button"
                disabled={loading}
                onClick={handleCheckout}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                {loading
                  ? 'Processing...'
                  : paymentMethod === 'wallet'
                    ? `Pay ${formatGHS(total)} from Wallet`
                    : `Pay ${formatGHS(total)} via Mobile Money`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
