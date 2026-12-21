import React, { useState } from 'react';
import { X, Wallet, CreditCard, ShieldCheck, Send, ShoppingCart, Trash2, CheckCircle2, Smartphone } from 'lucide-react';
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

export const BuyBundleModal: React.FC<BuyModalProps> = ({
  pkg,
  user,
  gateways,
  onClose,
  onSuccess,
  onLaunchSandbox,
}) => {
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('wallet');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [manualInfo, setManualInfo] = useState<{ reference: string; details: any } | null>(null);

  if (!pkg) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pkg) return;
    setLoading(true);
    setError('');
    try {
      const res = await api<any>('/api/orders/purchase', {
        method: 'POST',
        body: JSON.stringify({
          items: [{ packageId: pkg.id, beneficiaryPhone: phone }],
          paymentMethod,
        }),
      });

      if (res.paid) {
        onSuccess(`Order placed! ${pkg.network} ${pkg.label} for ${phone}.`);
        onClose();
        return;
      }

      if (res.mode === 'manual_momo') {
        setManualInfo({ reference: res.reference, details: res.manualDetails });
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-[#2563eb] to-[#4f46e5] p-5 text-white flex items-center justify-between">
          <div>
            <p className="text-xs text-white/80 font-medium">{pkg.network}</p>
            <h3 className="text-lg font-extrabold">
              Buy {pkg.label} — {formatGHS(pkg.price)}
            </h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {manualInfo ? (
          <div className="p-6 space-y-4">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-sm">
              <p className="font-bold text-amber-900">Complete Manual Mobile Money Transfer</p>
              <p className="text-xs text-amber-800">{manualInfo.details?.instructions}</p>
              <div className="text-xs space-y-1 pt-1 text-slate-700">
                <div>Network: <b>{manualInfo.details?.network}</b></div>
                <div>Number: <b>{manualInfo.details?.number}</b></div>
                <div>Name: <b>{manualInfo.details?.accountName}</b></div>
                <div>Amount: <b>{formatGHS(pkg.price)}</b></div>
                <div>Reference: <b className="font-mono">{manualInfo.reference}</b></div>
              </div>
            </div>
            <button
              onClick={() => {
                onSuccess(`Manual MoMo order recorded (${manualInfo.reference}). Super Admin will confirm shortly.`);
                onClose();
              }}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer"
            >
              I Have Sent the Payment
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Beneficiary Phone Number
              </label>
              <div className="relative">
                <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 0593469928"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Payment Method</label>
              <div className="space-y-2">
                <label className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${paymentMethod === 'wallet' ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200'}`}>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name="payMethod"
                      checked={paymentMethod === 'wallet'}
                      onChange={() => setPaymentMethod('wallet')}
                    />
                    <Wallet className="w-4 h-4 text-emerald-600" />
                    <span className="text-sm font-semibold text-slate-800">Wallet Balance</span>
                  </div>
                  <span className="text-xs font-bold text-emerald-600">{formatGHS(user.wallet_balance)}</span>
                </label>

                {gateways.map((gw) => (
                  <label
                    key={gw.provider}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${paymentMethod === gw.provider ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200'}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="payMethod"
                        checked={paymentMethod === gw.provider}
                        onChange={() => setPaymentMethod(gw.provider)}
                      />
                      <CreditCard className="w-4 h-4 text-blue-600" />
                      <span className="text-sm font-semibold text-slate-800">{gw.display_name}</span>
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                      {gw.hasLiveKeys ? 'Live API' : gw.mode}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</div>}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-sm transition cursor-pointer disabled:opacity-60"
            >
              {loading ? 'Processing...' : `Pay ${formatGHS(pkg.price)}`}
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
  const [manualInfo, setManualInfo] = useState<{ reference: string; details: any } | null>(null);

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

      if (res.mode === 'manual_momo') {
        setManualInfo({ reference: res.reference, details: res.manualDetails });
        return;
      }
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
          <button onClick={() => { setManualInfo(null); onClose(); }} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {manualInfo ? (
          <div className="p-6 space-y-4">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-sm">
              <p className="font-bold text-amber-900">Manual Mobile Money Top-Up</p>
              <p className="text-xs text-amber-800">{manualInfo.details?.instructions}</p>
              <div className="text-xs space-y-1 text-slate-700">
                <div>Network: <b>{manualInfo.details?.network}</b></div>
                <div>Number: <b>{manualInfo.details?.number}</b></div>
                <div>Name: <b>{manualInfo.details?.accountName}</b></div>
                <div>Amount: <b>{formatGHS(amount)}</b></div>
                <div>Reference: <b className="font-mono">{manualInfo.reference}</b></div>
              </div>
            </div>
            <button
              onClick={() => {
                setManualInfo(null);
                onSuccess(`Manual deposit submitted (${manualInfo.reference}). Super Admin will confirm and credit your wallet.`);
                onClose();
              }}
              className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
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
        )}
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const total = items.reduce((sum, i) => sum + Number(i.pkg.price), 0);

  async function handleCheckout() {
    setLoading(true);
    setError('');
    try {
      await api('/api/orders/purchase', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: 'wallet',
          items: items.map((i) => ({ packageId: i.pkg.id, beneficiaryPhone: i.phone })),
        }),
      });
      onClear();
      onSuccess(`Checkout complete! ${items.length} bundle order(s) submitted.`);
      onClose();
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
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {items.length === 0 ? (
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

              <div className="rounded-xl bg-slate-50 p-3.5 flex items-center justify-between text-sm">
                <span className="text-slate-600">Total (Wallet: {formatGHS(walletBalance)})</span>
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
                {loading ? 'Processing...' : `Pay ${formatGHS(total)} from Wallet`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
