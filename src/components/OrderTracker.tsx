import React, { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Package,
  Store,
  X,
} from 'lucide-react';
import { ThemeMode } from '../types';
import { api, formatDateTime, formatGHS } from '../lib/api';
import { getThemeClasses } from '../lib/theme';

interface OrderTrackerPanelProps {
  theme: ThemeMode;
  isAuthenticated?: boolean;
  initialQuery?: string;
}

export const OrderTrackerPanel: React.FC<OrderTrackerPanelProps> = ({
  theme,
  isAuthenticated = false,
  initialQuery = '',
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  const tc = getThemeClasses(theme);

  async function runTrack(q = query) {
    setLoading(true);
    setError('');
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api<any>(`/api/orders/track${qs}`);
      setOrders(res.orders || []);
      setSearched(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAuthenticated || initialQuery.trim()) {
      runTrack(initialQuery);
    }
  }, [isAuthenticated]);

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold">Live Order Tracker (Agents &amp; Non-Agents)</h2>
            <p className="text-xs text-white/85">
              Track any personal, storefront, or guest bundle order using Order Code (OI-...), Payment Ref, or Phone Number
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => runTrack(query)}
          className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runTrack(query);
        }}
        className={`rounded-2xl border p-4 shadow-xs flex flex-wrap gap-2.5 ${tc.surfaceBg}`}
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${tc.mutedText}`} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Enter Order Code (OI-...), Reference (BB-PS-...), or Phone (024...)"
            className={`w-full pl-10 pr-4 py-2.5 rounded-xl border text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${tc.inputBg}`}
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
        >
          {loading ? 'Tracking...' : 'Track Order'}
        </button>
        {isAuthenticated && query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              runTrack('');
            }}
            className={`px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${tc.inputBg}`}
          >
            Show All My Orders
          </button>
        )}
      </form>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${tc.surfaceBg}`}>
          <p className={tc.mutedText}>
            {searched
              ? 'No matching orders found. Double-check your Order Code (OI-...), Paystack Reference, or beneficiary phone number.'
              : 'Enter an Order Code, Paystack Reference, or Phone Number above to track live bundle delivery progress.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const statusColor =
              o.status === 'Delivered'
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                : o.status === 'Failed'
                  ? 'bg-red-500/15 text-red-400 border-red-500/30'
                  : o.status === 'Refunded'
                    ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                    : 'bg-amber-500/15 text-amber-500 border-amber-500/30';

            return (
              <div key={o.id} className={`rounded-2xl border p-5 space-y-4 shadow-xs ${tc.surfaceBg}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-sm">{o.order_code}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${statusColor}`}>
                        {o.status}
                      </span>
                      {o.store_name && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-400 text-[10px] font-bold">
                          <Store className="w-3 h-3" /> {o.store_name}
                        </span>
                      )}
                    </div>
                    <div className={`text-xs flex flex-wrap gap-x-4 gap-y-1 ${tc.mutedText}`}>
                      <span>Bundle: <b className="text-current">{o.network} {o.package_label}</b></span>
                      <span>Recipient: <b className="font-mono text-current">{o.beneficiary_phone}</b></span>
                      <span>Amount: <b className="text-current">{formatGHS(o.sale_price)}</b></span>
                      <span>Placed: <b>{formatDateTime(o.created_at)}</b></span>
                      {o.payment_reference && (
                        <span>Pay Ref: <b className="font-mono text-current">{o.payment_reference}</b></span>
                      )}
                    </div>
                  </div>
                </div>

                {o.customer_notice && o.status !== 'Delivered' && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{o.customer_notice}</span>
                  </div>
                )}

                {o.refund_method && (
                  <div className="text-xs font-semibold text-purple-400">
                    Refunded via <b>{o.refund_method}</b> ({o.refund_reference || 'Processed'})
                  </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
                  {(o.steps || []).map((st: any, idx: number) => (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border text-xs ${tc.subSurfaceBg} ${
                        st.done ? 'border-emerald-500/40' : 'opacity-70'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold mb-0.5">
                        {st.done ? (
                          o.status === 'Failed' && idx === 3 ? (
                            <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        )}
                        <span>{st.label}</span>
                      </div>
                      <div className={`text-[11px] ${tc.mutedText}`}>{st.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const OrderTrackerModal: React.FC<{
  open: boolean;
  theme: ThemeMode;
  isAuthenticated?: boolean;
  onClose: () => void;
}> = ({ open, theme, isAuthenticated = false, onClose }) => {
  if (!open) return null;
  const tc = getThemeClasses(theme);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className={`rounded-2xl max-w-3xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border p-5 space-y-4 ${tc.surfaceBg}`}>
        <div className="flex items-center justify-between">
          <h3 className="font-black text-base">BOSS_BUNDLE Universal Order Tracker</h3>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg border cursor-pointer ${tc.inputBg}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <OrderTrackerPanel theme={theme} isAuthenticated={isAuthenticated} />
      </div>
    </div>
  );
};
