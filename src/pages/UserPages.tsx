import React, { useEffect, useState } from 'react';
import {
  ShoppingCart,
  Wallet,
  TrendingUp,
  FileSpreadsheet,
  Download,
  Wifi,
  Eye,
  EyeOff,
  CheckCircle2,
  Clock,
  XCircle,
  Search,
  RotateCcw,
  Star,
  AlertTriangle,
  Users,
  Copy,
  Rocket,
  KeyRound,
  Shield,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { DataPackage, Order, PublicConfig, User } from '../types';
import { api, formatDate, formatDateTime, formatGHS } from '../lib/api';
import { PackageGrid } from '../components/PackageGrid';

export const DashboardView: React.FC<{
  user: User;
  config?: PublicConfig;
  packages: DataPackage[];
  darkMode: boolean;
  onBuyNow: (pkg: DataPackage) => void;
  onAddToCart: (pkg: DataPackage) => void;
  onOpenAddFunds: () => void;
  onOpenSendClaim: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
  refreshTrigger: number;
}> = ({
  user,
  config,
  packages,
  darkMode,
  onBuyNow,
  onAddToCart,
  onOpenAddFunds,
  onOpenSendClaim,
  onNotify,
  refreshTrigger,
}) => {
  const [summary, setSummary] = useState<any>(null);
  const [showPackages, setShowPackages] = useState(false);

  // Bulk Orders state
  const [bulkNetwork, setBulkNetwork] = useState('');
  const [bulkTab, setBulkTab] = useState<'excel' | 'text'>('excel');
  const [bulkRawText, setBulkRawText] = useState('');
  const [bulkFileName, setBulkFileName] = useState('');
  const [validated, setValidated] = useState<{ valid: any[]; invalid: any[]; totalCost: number } | null>(null);
  const [bulkPayMethod, setBulkPayMethod] = useState('paystack');
  const [bulkMomoNetwork, setBulkMomoNetwork] = useState('MTN MoMo');
  const [bulkMomoPhone, setBulkMomoPhone] = useState(user.phone || '');
  const [bulkPendingRef, setBulkPendingRef] = useState('');
  const [submittingBulk, setSubmittingBulk] = useState(false);

  useEffect(() => {
    api('/api/dashboard/summary').then(setSummary).catch(() => {});
  }, [refreshTrigger]);

  useEffect(() => {
    if (!bulkPendingRef) return;
    let active = true;
    const poll = async () => {
      try {
        const st = await api<any>(`/api/payments/status/${encodeURIComponent(bulkPendingRef)}`);
        if (!active) return;
        if (st.status === 'completed' && st.webhookVerified) {
          onNotify(`Payment confirmed! ${(st.orders || []).length} bulk order(s) dispatched.`);
          setBulkPendingRef('');
          setValidated(null);
          setBulkRawText('');
          setBulkFileName('');
          const s = await api('/api/dashboard/summary');
          setSummary(s);
        } else if (st.status === 'failed') {
          onNotify(st.failureReason || 'Bulk MoMo payment failed.', true);
          setBulkPendingRef('');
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
  }, [bulkPendingRef]);

  function handleDownloadTemplate() {
    const csv = 'phone,volume_gb\n0593469928,2\n0549723724,5\n';
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'boss_bundle_bulk_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setBulkRawText(String(reader.result || ''));
      setValidated(null);
    };
    reader.readAsText(file);
  }

  async function handleValidateBulk() {
    try {
      const res = await api<any>('/api/orders/bulk/validate', {
        method: 'POST',
        body: JSON.stringify({ network: bulkNetwork, rawText: bulkRawText }),
      });
      setValidated(res);
      if (res.valid.length === 0) {
        onNotify('No valid bulk order lines found.', true);
      } else {
        onNotify(`Validated ${res.valid.length} order(s) totaling ${formatGHS(res.totalCost)}.`);
      }
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  async function handleSubmitBulk() {
    if (!validated?.valid?.length) return;
    setSubmittingBulk(true);
    try {
      const res = await api<any>('/api/orders/purchase', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: bulkPayMethod,
          directMomo: bulkPayMethod === 'paystack',
          momoNetwork: bulkMomoNetwork,
          momoPhone: bulkMomoPhone || validated.valid[0]?.beneficiaryPhone || user.phone,
          items: validated.valid.map((v) => ({
            packageId: v.packageId,
            beneficiaryPhone: v.beneficiaryPhone,
          })),
        }),
      });
      if (res.paid) {
        onNotify(`Successfully placed ${validated.valid.length} bulk orders!`);
        setValidated(null);
        setBulkRawText('');
        setBulkFileName('');
        const s = await api('/api/dashboard/summary');
        setSummary(s);
      } else if (res.awaitingWebhook) {
        setBulkPendingRef(res.reference);
        onNotify(res.displayText || `MoMo prompt sent (Ref: ${res.reference}). Approve on your phone.`);
      } else if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      }
    } catch (err: any) {
      onNotify(err.message, true);
    } finally {
      setSubmittingBulk(false);
    }
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';
  const subText = darkMode ? 'text-slate-400' : 'text-slate-500';
  const today = summary?.todayOrders || {
    totalCount: 0,
    completedCount: 0,
    completedGb: 0,
    completedGhs: 0,
    pendingCount: 0,
    pendingGb: 0,
    pendingGhs: 0,
    afaCount: 0,
    afaGhs: 0,
    spentGhs: 0,
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-[#00a859] to-[#059669] p-4 sm:p-5 text-white shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <Wifi className="w-5 h-5" />
          </div>
          <div>
            <div className="font-extrabold text-sm">
              BOSS_BUNDLE WhatsApp Updates Channel ({config?.whatsappChannelPhone || config?.supportPhone || '0536072060'})
            </div>
            <p className="text-xs text-white/90">
              Join our official WhatsApp channel for price drops, network status alerts & platform updates.
            </p>
          </div>
        </div>
        <a
          href={config?.whatsappChannelUrl || config?.communityWhatsappUrl || 'https://wa.me/233536072060'}
          target="_blank"
          rel="noreferrer"
          className="px-4 py-2 rounded-xl bg-white text-emerald-700 hover:bg-emerald-50 font-extrabold text-xs shadow-xs whitespace-nowrap"
        >
          Open WhatsApp ({config?.whatsappChannelPhone || config?.supportPhone || '0536072060'})
        </a>
      </div>

      {/* Top 3 Summary Cards matching video */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: Today's Orders */}
        <div className={`rounded-2xl border p-5 shadow-xs flex items-start justify-between ${cardBg}`}>
          <div>
            <p className={`text-sm font-medium ${subText}`}>Today's Orders</p>
            <p className="text-3xl font-extrabold mt-1 mb-2.5">{today.totalCount}</p>
            <div className="space-y-1 text-xs">
              <div className="text-emerald-600 font-medium">
                ✓ {today.completedCount} completed ({today.completedGb}GB) ({formatGHS(today.completedGhs)})
              </div>
              <div className="text-amber-500 font-medium">
                ◔ {today.pendingCount} pending ({today.pendingGb}GB) ({formatGHS(today.pendingGhs)})
              </div>
              <div className="text-purple-600 font-medium">
                ★ {today.afaCount} AFA orders ({formatGHS(today.afaGhs)})
              </div>
              <div className="text-blue-600 font-semibold">
                ₵ {formatGHS(today.spentGhs)} spent
              </div>
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: Optional Wallet Balance */}
        <div className={`rounded-2xl border p-5 shadow-xs flex items-start justify-between ${cardBg}`}>
          <div className="flex-1 pr-3">
            <p className={`text-sm font-medium ${subText}`}>Optional Site Wallet</p>
            <p className="text-3xl font-extrabold mt-1 mb-1">
              {formatGHS(summary?.walletBalance ?? user.wallet_balance)}
            </p>
            <p className={`text-[11px] mb-3 ${subText}`}>
              Not required — pay per order via Mobile Money
            </p>
            <div className="space-y-2 max-w-[160px]">
              <button
                type="button"
                onClick={onOpenAddFunds}
                className="w-full py-2 px-4 rounded-xl bg-[#007bff] hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Funds
              </button>
              <button
                type="button"
                onClick={onOpenSendClaim}
                className="w-full py-2 px-4 rounded-xl bg-[#6f2cf3] hover:bg-purple-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer"
              >
                Send & Claim
              </button>
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: Wallet Credit for Today */}
        <div className={`rounded-2xl border p-5 shadow-xs flex items-start justify-between ${cardBg}`}>
          <div>
            <p className={`text-sm font-medium ${subText}`}>Wallet Credit for Today</p>
            <p className="text-3xl font-extrabold mt-1 mb-2">
              {formatGHS(summary?.todayWalletCredit ?? 0)}
            </p>
            <p className="text-xs text-amber-500 font-medium">
              ↗ Wallet credit for today
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Bulk Orders (Excel/Text) matching video */}
      <div className={`rounded-2xl border p-5 shadow-xs ${cardBg}`}>
        <div className="flex items-center gap-2 font-bold text-base mb-4">
          <FileSpreadsheet className="w-5 h-5 text-blue-600" />
          <span>Bulk Orders (Excel/Text)</span>
        </div>

        <div className="flex flex-wrap items-center gap-3 mb-4">
          <div className="w-56">
            <label className={`block text-xs font-medium mb-1 ${subText}`}>Select Network</label>
            <select
              value={bulkNetwork}
              onChange={(e) => { setBulkNetwork(e.target.value); setValidated(null); }}
              className={`w-full px-3 py-2 rounded-xl border text-sm ${
                darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <option value="">Choose network</option>
              <option value="AT - iShare">AT - iShare</option>
              <option value="TELECEL">TELECEL</option>
              <option value="MTN">MTN</option>
              <option value="AT - BigTime">AT - BigTime</option>
            </select>
          </div>

          <div className="flex items-center gap-2 pt-5">
            <button
              type="button"
              onClick={() => setBulkTab('excel')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                bulkTab === 'excel'
                  ? 'bg-[#007bff] text-white shadow-xs'
                  : darkMode
                  ? 'bg-slate-700 text-slate-300'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              Excel Upload
            </button>
            <button
              type="button"
              onClick={() => setBulkTab('text')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                bulkTab === 'text'
                  ? 'bg-[#007bff] text-white shadow-xs'
                  : darkMode
                  ? 'bg-slate-700 text-slate-300'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              Text Input
            </button>
          </div>
        </div>

        {bulkTab === 'excel' ? (
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <label className={`flex-1 min-w-[240px] flex items-center gap-3 px-3 py-2 rounded-xl border text-sm cursor-pointer ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-300' : 'bg-white border-slate-200 text-slate-600'
            }`}>
              <span className="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-200">
                Choose File
              </span>
              <span className="truncate text-xs">{bulkFileName || 'No file chosen (.csv / .txt)'}</span>
              <input type="file" accept=".csv,.txt" onChange={handleFileChange} className="hidden" />
            </label>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="px-4 py-2.5 rounded-xl border border-blue-200 text-blue-600 hover:bg-blue-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Template
            </button>
          </div>
        ) : (
          <div className="mb-4">
            <textarea
              rows={4}
              value={bulkRawText}
              onChange={(e) => { setBulkRawText(e.target.value); setValidated(null); }}
              placeholder={'Paste lines as: phone,volume_gb\n0593469928,2\n0549723724,5'}
              className={`w-full p-3 rounded-xl border text-xs font-mono ${
                darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleValidateBulk}
            className="px-6 py-2.5 rounded-xl bg-[#007bff] hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-wide shadow-xs cursor-pointer"
          >
            VALIDATE
          </button>

          {validated && validated.valid.length > 0 && (
            <>
              <select
                value={bulkPayMethod}
                onChange={(e) => setBulkPayMethod(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 font-semibold"
              >
                <option value="paystack">Paystack Mobile Money</option>
                <option value="wallet">Optional Wallet Balance</option>
              </select>
              {bulkPayMethod === 'paystack' && (
                <>
                  <select
                    value={bulkMomoNetwork}
                    onChange={(e) => setBulkMomoNetwork(e.target.value)}
                    className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
                  >
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Telecel Cash">Telecel Cash</option>
                    <option value="AT Money">AirtelTigo Money</option>
                  </select>
                  <input
                    type="tel"
                    value={bulkMomoPhone}
                    onChange={(e) => setBulkMomoPhone(e.target.value)}
                    placeholder="Paying MoMo number"
                    className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 w-36"
                  />
                </>
              )}
              <button
                type="button"
                disabled={submittingBulk || Boolean(bulkPendingRef)}
                onClick={handleSubmitBulk}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
              >
                {submittingBulk
                  ? 'Sending MoMo Prompt...'
                  : bulkPendingRef
                    ? `Awaiting MoMo Approval (${bulkPendingRef})...`
                    : `Pay ${formatGHS(validated.totalCost)} (${bulkPayMethod === 'wallet' ? 'Wallet' : 'MoMo'}) & Send ${validated.valid.length} Orders`}
              </button>
            </>
          )}
        </div>

        {validated && (
          <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
            <div>Valid rows: <b className="text-emerald-600">{validated.valid.length}</b> • Invalid rows: <b className="text-red-500">{validated.invalid.length}</b> • Total: <b>{formatGHS(validated.totalCost)}</b></div>
            {validated.invalid.slice(0, 3).map((inv) => (
              <div key={inv.line} className="text-red-500">Line {inv.line}: {inv.reason} ({inv.raw})</div>
            ))}
          </div>
        )}
      </div>

      {/* View / Hide Data Packages Banner Button matching video */}
      <div className="flex flex-col items-center py-1">
        <button
          type="button"
          onClick={() => setShowPackages((s) => !s)}
          className="w-full max-w-md py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-lg transition cursor-pointer"
        >
          {showPackages ? <EyeOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
          {showPackages ? 'Hide Data Packages' : 'View Data Packages Here'}
        </button>
        <p className={`text-xs mt-2 ${subText}`}>
          Browse and purchase data packages from various networks
        </p>
      </div>

      {showPackages && (
        <PackageGrid
          packages={packages}
          darkMode={darkMode}
          onBuyNow={onBuyNow}
          onAddToCart={onAddToCart}
        />
      )}
    </div>
  );
};

export const OrdersView: React.FC<{
  darkMode: boolean;
  onFileComplaint: (orderCode: string) => void;
  refreshTrigger: number;
}> = ({ darkMode, onFileComplaint, refreshTrigger }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState({ total: 0, completed: 0, processing: 0, failed: 0 });
  const [network, setNetwork] = useState('');
  const [status, setStatus] = useState('');
  const [range, setRange] = useState('7d');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  async function loadOrders() {
    const params = new URLSearchParams();
    if (network) params.set('network', network);
    if (status) params.set('status', status);
    if (range) params.set('range', range);
    if (search) params.set('search', search);
    const data = await api<any>(`/api/orders?${params.toString()}`);
    setOrders(data.orders);
    setSummary(data.summary);
  }

  useEffect(() => {
    loadOrders().catch(() => {});
  }, [refreshTrigger]);

  function exportCsv() {
    const header = 'Order Code,Network,Package,Beneficiary,Amount,Status,Date\n';
    const rows = orders
      .map((o) => `${o.order_code},${o.network},${o.package_label},${o.beneficiary_phone},${o.sale_price},${o.status},${o.created_at}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'boss_bundle_orders.csv';
    a.click();
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  return (
    <div className="space-y-5">
      {/* Hero Banner matching video */}
      <div className="bg-gradient-to-r from-[#2563eb] via-[#3b5bdb] to-[#4f46e5] rounded-2xl p-6 text-white flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold">My Orders</h2>
            <p className="text-xs text-white/85">Track and manage your data package orders</p>
          </div>
        </div>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Orders', value: summary.total, icon: ShoppingCart, color: 'bg-blue-50 text-blue-600' },
          { label: 'Completed', value: summary.completed, icon: CheckCircle2, color: 'bg-emerald-50 text-emerald-600' },
          { label: 'Processing', value: summary.processing, icon: Clock, color: 'bg-amber-50 text-amber-600' },
          { label: 'Failed', value: summary.failed, icon: XCircle, color: 'bg-red-50 text-red-500' },
        ].map((k) => (
          <div key={k.label} className={`rounded-2xl border p-4 flex items-center justify-between shadow-xs ${cardBg}`}>
            <div>
              <p className="text-xs text-slate-500 font-medium">{k.label}</p>
              <p className="text-2xl font-extrabold mt-1">{k.value}</p>
            </div>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center ${k.color}`}>
              <k.icon className="w-5 h-5" />
            </div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className={`rounded-2xl border p-5 shadow-xs ${cardBg}`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-sm">Filter Orders</h3>
          <button
            type="button"
            onClick={() => { setNetwork(''); setStatus(''); setRange('all'); setSearch(''); }}
            className="text-xs text-slate-500 hover:text-blue-600 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select value={network} onChange={(e) => setNetwork(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700">
            <option value="">All Networks</option>
            <option value="AT - iShare">AT - iShare</option>
            <option value="TELECEL">TELECEL</option>
            <option value="MTN">MTN</option>
            <option value="AT - BigTime">AT - BigTime</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700">
            <option value="">All Status</option>
            <option value="Delivered">Delivered</option>
            <option value="Awaiting approval">Awaiting approval</option>
            <option value="Processing">Processing</option>
            <option value="Pending">Pending</option>
            <option value="Refunded">Refunded</option>
            <option value="Failed">Failed</option>
          </select>
          <select value={range} onChange={(e) => setRange(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700">
            <option value="7d">Last 7 Days</option>
            <option value="today">Today</option>
            <option value="30d">Last 30 Days</option>
            <option value="all">All Time</option>
          </select>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search orders..."
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
          />
          <button
            type="button"
            onClick={loadOrders}
            className="py-2 px-4 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#4f46e5] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" /> Apply Filters
          </button>
        </div>
      </div>

      {/* Orders List Table */}
      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-sm">Orders List</h3>
          <button
            type="button"
            onClick={exportCsv}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Order Details</th>
                <th className="px-4 py-3">Beneficiary Number</th>
                <th className="px-4 py-3">Volume</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    No orders yet. Once you purchase a data bundle on BOSS_BUNDLE, it will appear here.
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-800">{o.network} {o.package_label}</div>
                      <div className="text-[11px] font-mono text-slate-400">#{o.order_code}</div>
                      {o.customer_notice && o.status !== 'Delivered' && (
                        <div className="mt-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5 max-w-xs">
                          {o.customer_notice}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium">{o.beneficiary_phone}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold">{o.volume_gb}.0 GB</span>
                    </td>
                    <td className="px-4 py-3 font-bold">{formatGHS(o.sale_price)}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(o.created_at)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          o.status === 'Delivered'
                            ? 'bg-emerald-50 text-emerald-700'
                            : o.status === 'Failed'
                            ? 'bg-red-50 text-red-600'
                            : o.status === 'Refunded'
                            ? 'bg-purple-50 text-purple-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {o.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(o)}
                          className="text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => onFileComplaint(o.order_code)}
                          className="text-amber-600 hover:underline font-semibold cursor-pointer"
                        >
                          Complaint
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-3 text-sm">
            <h3 className="font-extrabold text-base text-slate-900">Order {selectedOrder.order_code}</h3>
            <div className="space-y-1.5 text-xs text-slate-600">
              <div>Network: <b>{selectedOrder.network}</b></div>
              <div>Package: <b>{selectedOrder.package_label}</b></div>
              <div>Beneficiary: <b>{selectedOrder.beneficiary_phone}</b></div>
              <div>Amount: <b>{formatGHS(selectedOrder.sale_price)}</b></div>
              <div>Payment: <b>{selectedOrder.payment_method}</b></div>
              <div>Fulfillment Source: <b>{selectedOrder.fulfillment_source}</b></div>
              <div>Status: <b>{selectedOrder.status}</b></div>
              {selectedOrder.customer_notice && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
                  {selectedOrder.customer_notice}
                </div>
              )}
              {selectedOrder.refund_method && (
                <div>Refund: <b>{selectedOrder.refund_method}</b> ({selectedOrder.refund_reference || 'Processed'})</div>
              )}
              {selectedOrder.fulfillment_response && (
                <div className="p-2 rounded-lg bg-slate-50 border text-[11px] font-mono break-all">
                  {selectedOrder.fulfillment_response}
                </div>
              )}
            </div>
            <button
              onClick={() => setSelectedOrder(null)}
              className="w-full py-2 rounded-xl bg-slate-900 text-white font-bold text-xs cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const AfaOrdersView: React.FC<{
  config: PublicConfig;
  darkMode: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
  onLaunchSandbox: (ref: string, amount: number, provider: string) => void;
  refreshTrigger: number;
}> = ({ config, darkMode, onNotify, onLaunchSandbox, refreshTrigger }) => {
  const [orders, setOrders] = useState<any[]>([]);
  const [summary, setSummary] = useState({ total: 0, pending: 0, processing: 0, delivered: 0, cancelled: 0 });
  const [showForm, setShowForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [dob, setDob] = useState('');
  const [location, setLocation] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('paystack');

  useEffect(() => {
    api<any>('/api/afa-orders').then((d) => {
      setOrders(d.orders);
      setSummary(d.summary);
    }).catch(() => {});
  }, [refreshTrigger]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api<any>('/api/afa-orders', {
        method: 'POST',
        body: JSON.stringify({ fullName, phone, idNumber, dob, location, paymentMethod }),
      });
      if (res.paid) {
        onNotify(`AFA Registration submitted (${res.orderCode}).`);
        setShowForm(false);
        setFullName(''); setPhone(''); setIdNumber(''); setDob(''); setLocation('');
        const d = await api<any>('/api/afa-orders');
        setOrders(d.orders); setSummary(d.summary);
      } else if (res.awaitingWebhook) {
        onNotify(res.displayText || `MoMo prompt sent (${res.reference}). Approve on your phone.`);
        setShowForm(false);
      } else if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      } else if (res.sandboxPrompt) {
        onLaunchSandbox(res.reference, config.afaPrice, paymentMethod);
      }
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 shadow-md">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
            <Star className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold">My AFA Orders</h2>
            <p className="text-xs text-white/85">Manage and track your MTN AFA registration requests in one place</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="px-4 py-2 rounded-xl bg-white text-indigo-700 font-bold text-xs shadow-sm cursor-pointer"
        >
          + Register AFA ({formatGHS(config.afaPrice)})
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className={`rounded-2xl border p-5 shadow-xs space-y-4 ${cardBg}`}>
          <h3 className="font-bold text-sm">New MTN AFA Registration</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="MTN Phone Number" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input required value={idNumber} onChange={(e) => setIdNumber(e.target.value)} placeholder="Ghana Card / ID Number" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input required type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input required value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Town / Region" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800">
              <option value="paystack">Paystack Mobile Money</option>
              {config.paymentGateways.filter((g) => g.provider !== 'paystack').map((g) => (
                <option key={g.provider} value={g.provider}>{g.display_name}</option>
              ))}
              <option value="wallet">Optional Wallet Balance</option>
            </select>
          </div>
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer">
            Submit AFA Registration ({formatGHS(config.afaPrice)})
          </button>
        </form>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Orders', value: summary.total },
          { label: 'Pending', value: summary.pending },
          { label: 'Processing', value: summary.processing },
          { label: 'Delivered', value: summary.delivered },
          { label: 'Cancelled', value: summary.cancelled },
        ].map((k) => (
          <div key={k.label} className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}>
            <p className="text-xs text-slate-500 font-medium">{k.label}</p>
            <p className="text-2xl font-extrabold mt-1">{k.value}</p>
          </div>
        ))}
      </div>

      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 font-bold text-sm">AFA Orders</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Order Code</th>
                <th className="px-4 py-3">Transaction Code</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-400">
                    No AFA Orders Found — You haven't submitted any AFA registration requests yet.
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-mono font-bold">{o.order_code}</td>
                    <td className="px-4 py-3 font-mono">{o.transaction_code}</td>
                    <td className="px-4 py-3">{formatDate(o.created_at)}</td>
                    <td className="px-4 py-3">{o.full_name} ({o.phone})</td>
                    <td className="px-4 py-3 font-semibold">{o.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const TransactionsView: React.FC<{ darkMode: boolean; refreshTrigger: number }> = ({ darkMode, refreshTrigger }) => {
  const [data, setData] = useState<any>({ transactions: [], balance: 0, totalTransactions: 0, dayStats: { income: 0, expenses: 0, refunds: 0 } });
  const [type, setType] = useState('');
  const [source, setSource] = useState('');
  const [range, setRange] = useState('all');
  const [statsDate, setStatsDate] = useState(new Date().toISOString().slice(0, 10));

  async function load() {
    const p = new URLSearchParams();
    if (type) p.set('type', type);
    if (source) p.set('source', source);
    if (range) p.set('range', range);
    if (statsDate) p.set('statsDate', statsDate);
    const res = await api<any>(`/api/transactions?${p.toString()}`);
    setData(res);
  }

  useEffect(() => {
    load().catch(() => {});
  }, [refreshTrigger]);

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 shadow-md">
        <div>
          <h2 className="text-xl font-extrabold">My Transactions</h2>
          <p className="text-xs text-white/85">View and monitor all your transaction history in one place</p>
        </div>
        <div className="px-4 py-2 rounded-xl bg-white/15 border border-white/20 text-right">
          <div className="text-[11px] text-white/80">Current Balance</div>
          <div className="text-lg font-extrabold">{formatGHS(data.balance)}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}>
          <p className="text-xs text-slate-500">Total Transactions</p>
          <p className="text-2xl font-extrabold mt-1">{data.totalTransactions}</p>
        </div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}>
          <p className="text-xs text-slate-500">Selected Day Income</p>
          <p className="text-2xl font-extrabold mt-1 text-emerald-600">{formatGHS(data.dayStats.income)}</p>
        </div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}>
          <p className="text-xs text-slate-500">Selected Day Expenses</p>
          <p className="text-2xl font-extrabold mt-1 text-red-500">{formatGHS(data.dayStats.expenses)}</p>
        </div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}>
          <p className="text-xs text-slate-500">Selected Day Refunds</p>
          <p className="text-2xl font-extrabold mt-1 text-blue-600">{formatGHS(data.dayStats.refunds)}</p>
        </div>
      </div>

      <div className={`rounded-2xl border p-5 shadow-xs ${cardBg}`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select value={type} onChange={(e) => setType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700">
            <option value="">All Types</option>
            <option value="WALLET TOPUP">WALLET TOPUP</option>
            <option value="BUNDLE PURCHASE">BUNDLE PURCHASE</option>
            <option value="STORE PURCHASE">STORE PURCHASE</option>
            <option value="REFUND">REFUND</option>
          </select>
          <select value={source} onChange={(e) => setSource(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700">
            <option value="">All Sources</option>
            <option value="WALLET">WALLET</option>
            <option value="PAYSTACK">PAYSTACK</option>
            <option value="FLUTTERWAVE">FLUTTERWAVE</option>
            <option value="SUPER ADMIN">SUPER ADMIN</option>
          </select>
          <select value={range} onChange={(e) => setRange(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700">
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
          </select>
          <input type="date" value={statsDate} onChange={(e) => setStatsDate(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700" />
          <button onClick={load} className="py-2 px-4 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#4f46e5] text-white font-bold text-xs cursor-pointer">
            Apply Filters
          </button>
        </div>
      </div>

      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-sm">Transactions List</h3>
          <button onClick={load} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Transaction ID</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Balance Before</th>
                <th className="px-4 py-3">Balance After</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Order ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.transactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No transactions yet. Transactions will appear here only after wallet funding or bundle purchases are made on your site.
                  </td>
                </tr>
              ) : (
                data.transactions.map((t: any) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(t.created_at)}</td>
                    <td className="px-4 py-3 font-mono text-blue-600">{t.transaction_id}</td>
                    <td className="px-4 py-3 font-semibold">{t.type}</td>
                    <td className="px-4 py-3">{t.source}</td>
                    <td className={`px-4 py-3 font-bold ${t.amount >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                      {t.amount >= 0 ? '+' : '-'}{formatGHS(Math.abs(t.amount))}
                    </td>
                    <td className="px-4 py-3">{formatGHS(t.balance_before)}</td>
                    <td className="px-4 py-3">{formatGHS(t.balance_after)}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[11px]">{t.status}</span>
                    </td>
                    <td className="px-4 py-3 font-mono">{t.order_code || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const ProfileView: React.FC<{
  user: User;
  darkMode: boolean;
  onUserUpdated: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}> = ({ user, darkMode, onUserUpdated, onNotify }) => {
  const [meData, setMeData] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState(user.first_name);
  const [lastName, setLastName] = useState(user.last_name);
  const [phone, setPhone] = useState(user.phone);
  const [whatsapp, setWhatsapp] = useState(user.whatsapp || '');
  const [businessName, setBusinessName] = useState(user.business_name || '');
  const [apiKey, setApiKey] = useState(user.api_key || '');

  useEffect(() => {
    api<any>('/api/auth/me').then((d) => {
      setMeData(d);
      setApiKey(d.user.api_key || '');
    }).catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ firstName, lastName, phone, whatsapp, businessName }),
      });
      setEditing(false);
      onUserUpdated();
      onNotify('Profile updated.');
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  async function handleGenerateKey() {
    try {
      const res = await api<{ apiKey: string }>('/api/profile/api-key', { method: 'POST' });
      setApiKey(res.apiKey);
      onNotify('New API Key generated.');
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';
  const stats = meData?.stats || { totalOrders: 0, completedOrders: 0, successRate: 0, lifetimeSpent: 0, monthSpent: 0, yearSpent: 0 };

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 shadow-md">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-white/20 border-2 border-white/50 flex items-center justify-center text-2xl font-black">
            {user.first_name[0]}{user.last_name[0]}
          </div>
          <div>
            <h2 className="text-xl font-extrabold">{user.first_name} {user.last_name}</h2>
            <p className="text-xs text-white/85">{user.email}</p>
            <div className="flex items-center gap-2 mt-2">
              <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-bold uppercase">
                {user.role === 'user' ? 'Non-Agent' : user.role}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-400/30 text-[11px] font-bold uppercase">
                {user.status}
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditing((e) => !e)}
          className="px-4 py-2 rounded-xl bg-white text-indigo-700 font-bold text-xs cursor-pointer"
        >
          {editing ? 'Cancel Edit' : 'Edit Profile'}
        </button>
      </div>

      {editing && (
        <form onSubmit={handleSave} className={`rounded-2xl border p-5 shadow-xs space-y-3 ${cardBg}`}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First Name" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last Name" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="WhatsApp" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Business Name" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer">
            Save Changes
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className={`lg:col-span-2 rounded-2xl border p-5 shadow-xs space-y-4 ${cardBg}`}>
          <h3 className="font-bold text-sm">Personal & Account Information</h3>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div><span className="text-slate-400 block">First Name</span><b>{user.first_name}</b></div>
            <div><span className="text-slate-400 block">Last Name</span><b>{user.last_name}</b></div>
            <div><span className="text-slate-400 block">Username</span><b>{user.username}</b></div>
            <div><span className="text-slate-400 block">Phone</span><b>{user.phone}</b></div>
            <div><span className="text-slate-400 block">WhatsApp</span><b>{user.whatsapp || 'Not provided'}</b></div>
            <div><span className="text-slate-400 block">Business Name</span><b>{user.business_name || '—'}</b></div>
            <div><span className="text-slate-400 block">Member Since</span><b>{formatDate(user.created_at)}</b></div>
            <div><span className="text-slate-400 block">Store Access</span><b>{user.store_access ? 'Granted by Super Admin' : 'Not Granted'}</b></div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 p-5 text-white shadow-sm">
            <p className="text-xs text-white/80 font-medium">Current Wallet Balance</p>
            <p className="text-3xl font-extrabold mt-1">{formatGHS(user.wallet_balance)}</p>
            <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-white/20 text-xs">
              <div><span className="text-white/75 block">This Month</span><b>{formatGHS(stats.monthSpent)}</b></div>
              <div><span className="text-white/75 block">This Year</span><b>{formatGHS(stats.yearSpent)}</b></div>
            </div>
          </div>

          <div className={`rounded-2xl border p-5 shadow-xs ${cardBg}`}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-sm flex items-center gap-1.5"><KeyRound className="w-4 h-4 text-purple-600" /> API Keys</h3>
              {user.role !== 'user' && (
                <button onClick={handleGenerateKey} className="px-3 py-1 rounded-lg bg-purple-600 text-white text-xs font-bold cursor-pointer">
                  + Generate
                </button>
              )}
            </div>
            {user.role === 'user' ? (
              <p className="text-xs text-slate-400">API keys are available to approved Agents.</p>
            ) : apiKey ? (
              <div className="p-2.5 rounded-lg bg-slate-100 text-slate-800 font-mono text-[11px] break-all">{apiKey}</div>
            ) : (
              <p className="text-xs text-slate-400">No API keys generated yet.</p>
            )}
          </div>
        </div>
      </div>

      <div className={`rounded-2xl border p-5 shadow-xs ${cardBg}`}>
        <h3 className="font-bold text-sm mb-4">Transaction & Order Statistics</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
          <div className="p-3 rounded-xl bg-slate-50 text-slate-800"><div className="text-xs text-slate-500">Total Orders</div><div className="text-xl font-extrabold">{stats.totalOrders}</div></div>
          <div className="p-3 rounded-xl bg-slate-50 text-slate-800"><div className="text-xs text-slate-500">Completed</div><div className="text-xl font-extrabold text-emerald-600">{stats.completedOrders}</div></div>
          <div className="p-3 rounded-xl bg-slate-50 text-slate-800"><div className="text-xs text-slate-500">Success Rate</div><div className="text-xl font-extrabold text-blue-600">{stats.successRate}%</div></div>
          <div className="p-3 rounded-xl bg-slate-50 text-slate-800"><div className="text-xs text-slate-500">Lifetime Spent</div><div className="text-xl font-extrabold text-purple-600">{formatGHS(stats.lifetimeSpent)}</div></div>
        </div>
      </div>
    </div>
  );
};

export const ComplaintsView: React.FC<{
  darkMode: boolean;
  prefillOrderCode?: string;
  onNotify: (msg: string, isError?: boolean) => void;
}> = ({ darkMode, prefillOrderCode = '', onNotify }) => {
  const [data, setData] = useState<any>({ complaints: [], summary: { total: 0, resolving: 0, resolved: 0, cancelled: 0 } });
  const [orderCode, setOrderCode] = useState(prefillOrderCode);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setOrderCode(prefillOrderCode);
  }, [prefillOrderCode]);

  async function load() {
    const res = await api<any>('/api/complaints');
    setData(res);
  }
  useEffect(() => { load().catch(() => {}); }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api<any>('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({ orderCode, subject, message }),
      });
      onNotify(`Complaint submitted (${res.ticketNumber}).`);
      setSubject(''); setMessage(''); setOrderCode('');
      load();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#7c3aed] to-[#db2777] rounded-2xl p-6 text-white flex items-center gap-3.5 shadow-md">
        <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-xl font-extrabold">My Complaints</h2>
          <p className="text-xs text-white/85">Monitor the status of your complaints and view responses from support</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Total Complaints</p><p className="text-2xl font-extrabold mt-1">{data.summary.total}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Resolving</p><p className="text-2xl font-extrabold mt-1 text-amber-500">{data.summary.resolving}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Resolved</p><p className="text-2xl font-extrabold mt-1 text-emerald-600">{data.summary.resolved}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Cancelled</p><p className="text-2xl font-extrabold mt-1 text-red-500">{data.summary.cancelled}</p></div>
      </div>

      <form onSubmit={handleSubmit} className={`rounded-2xl border p-5 shadow-xs space-y-3 ${cardBg}`}>
        <h3 className="font-bold text-sm">Submit a New Complaint</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input value={orderCode} onChange={(e) => setOrderCode(e.target.value)} placeholder="Order Code (Optional, e.g. OI-...)" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
          <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
        </div>
        <textarea required rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe the issue..." className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
        <button type="submit" className="px-5 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer">Submit Ticket</button>
      </form>

      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 font-bold text-sm">Complaints List</div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Ticket</th>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Subject & Reply</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Date</th>
            </tr>
          </thead>
          <tbody>
            {data.complaints.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No complaints submitted.</td></tr>
            ) : (
              data.complaints.map((c: any) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-mono font-bold">{c.ticket_number}</td>
                  <td className="px-4 py-3 font-mono">{c.order_code || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold">{c.subject}</div>
                    <div className="text-slate-500">{c.message}</div>
                    {c.admin_reply && <div className="mt-1 text-emerald-700 font-semibold">Admin: {c.admin_reply}</div>}
                  </td>
                  <td className="px-4 py-3 font-semibold">{c.status}</td>
                  <td className="px-4 py-3">{formatDate(c.created_at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const ReferralsView: React.FC<{ darkMode: boolean; onNotify: (msg: string) => void }> = ({ darkMode, onNotify }) => {
  const [data, setData] = useState<any>({
    referralCode: '',
    canGenerateAgentCodes: false,
    generatedCodes: [],
    referrals: [],
    bonuses: [],
    summary: { totalReferrals: 0, totalBonuses: 0, pendingBonuses: 0 },
  });
  const [note, setNote] = useState('');
  const [generating, setGenerating] = useState(false);

  async function loadReferrals() {
    const res = await api<any>('/api/referrals');
    setData(res);
  }

  useEffect(() => {
    loadReferrals().catch(() => {});
  }, []);

  async function handleGenerateAgentCode() {
    setGenerating(true);
    try {
      const res = await api<any>('/api/referrals/generate', {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      setNote('');
      onNotify(`Generated Agent Referral Code: ${res.referralCode}`);
      loadReferrals();
    } catch (err: any) {
      onNotify(err.message);
    } finally {
      setGenerating(false);
    }
  }

  const refLink = `${window.location.origin}/?ref=${data.referralCode}${data.canGenerateAgentCodes ? '&role=agent' : ''}`;
  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  function copy(text: string) {
    navigator.clipboard.writeText(text);
    onNotify('Copied to clipboard!');
  }

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white flex items-center gap-3.5 shadow-md">
        <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center"><Users className="w-5 h-5" /></div>
        <div>
          <h2 className="text-xl font-extrabold">Referral Dashboard</h2>
          <p className="text-xs text-white/85">Track your referrals and generate Agent referral codes right from the site</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Total Referrals</p><p className="text-2xl font-extrabold mt-1">{data.summary.totalReferrals}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Total Bonuses</p><p className="text-2xl font-extrabold mt-1 text-emerald-600">{formatGHS(data.summary.totalBonuses)}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Pending Bonuses</p><p className="text-2xl font-extrabold mt-1 text-amber-500">{formatGHS(data.summary.pendingBonuses)}</p></div>
      </div>

      <div className={`rounded-2xl border p-5 shadow-xs space-y-3 ${cardBg}`}>
        <h3 className="font-bold text-sm">Your Referral Code & Invite Link</h3>
        <div className="flex gap-2">
          <input readOnly value={data.referralCode} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs bg-slate-50 text-slate-800" />
          <button onClick={() => copy(data.referralCode)} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy Code</button>
        </div>
        <div className="flex gap-2">
          <input readOnly value={refLink} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs bg-slate-50 text-slate-800" />
          <button onClick={() => copy(refLink)} className="px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Copy Link</button>
        </div>
      </div>

      <div className={`rounded-2xl border p-5 shadow-xs space-y-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm">Generate Agent Referral Codes</h3>
            <p className="text-xs text-slate-500">
              {data.canGenerateAgentCodes
                ? 'Generate unique referral codes to give to new Agents so they can register on the login page.'
                : 'Agent referral code generation unlocks automatically once your account is an Agent.'}
            </p>
          </div>
        </div>

        {data.canGenerateAgentCodes && (
          <>
            <div className="flex flex-wrap gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional label (e.g. New agent in Kumasi)"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-800"
              />
              <button
                type="button"
                disabled={generating}
                onClick={handleGenerateAgentCode}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {generating ? 'Generating...' : 'Generate Agent Referral Code'}
              </button>
            </div>

            {(data.generatedCodes || []).length > 0 && (
              <div className="space-y-2 pt-2">
                {data.generatedCodes.map((c: any) => {
                  const directUrl = `${window.location.origin}/?ref=${c.code}&role=agent`;
                  return (
                    <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
                      <div>
                        <span className="font-mono font-black text-purple-700">{c.code}</span>
                        {c.note && <span className="ml-2 text-slate-500">({c.note})</span>}
                        <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                          {c.status === 'used' ? `Used by @${c.used_by_username || 'agent'}` : c.status}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        {c.status === 'active' && (
                          <>
                            <button onClick={() => copy(c.code)} className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer">
                              Copy Code
                            </button>
                            <button onClick={() => copy(directUrl)} className="px-3 py-1 rounded-lg bg-purple-600 text-white font-bold cursor-pointer">
                              Copy Agent Link
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 font-bold text-sm">Your Referrals ({data.referrals.length} Total)</div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr><th className="px-4 py-3">Username</th><th className="px-4 py-3">Name</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Joined</th></tr>
          </thead>
          <tbody>
            {data.referrals.length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">No referrals yet. Share your referral link to get started!</td></tr>
            ) : (
              data.referrals.map((r: any) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-semibold">{r.username}</td>
                  <td className="px-4 py-3">{r.first_name} {r.last_name}</td>
                  <td className="px-4 py-3 uppercase">{r.role}</td>
                  <td className="px-4 py-3">{formatDate(r.created_at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const RoleUpgradeView: React.FC<{
  user: User;
  darkMode: boolean;
  onUserUpdated: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}> = ({ user, darkMode, onUserUpdated, onNotify }) => {
  const [info, setInfo] = useState<any>(null);
  const [businessName, setBusinessName] = useState(user.business_name || '');
  const [requestedStoreName, setRequestedStoreName] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    api('/api/role-upgrade').then(setInfo).catch(() => {});
  }, []);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api<any>('/api/role-upgrade', {
        method: 'POST',
        body: JSON.stringify({ businessName, requestedStoreName, reason }),
      });
      onNotify(res.message);
      onUserUpdated();
      const d = await api('/api/role-upgrade');
      setInfo(d);
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white shadow-md">
        <div className="flex items-center gap-3">
          <Rocket className="w-6 h-6" />
          <div>
            <h2 className="text-xl font-extrabold">Upgrade Your Role</h2>
            <p className="text-xs text-white/85">Get better pricing and unlock agent bundle storefront creation</p>
          </div>
        </div>
        <div className="mt-3 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-bold">
          Current Role: <span className="uppercase">{user.role === 'user' ? 'NON-AGENT' : user.role}</span>
        </div>
      </div>

      {user.role !== 'user' ? (
        <div className={`rounded-2xl border p-12 text-center shadow-xs ${cardBg}`}>
          <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-4">
            <Shield className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-extrabold">Congratulations!</h3>
          <p className="text-sm text-slate-500 mt-1">
            You have {user.role === 'super_admin' ? 'Super Admin' : 'Agent'} status.
            {user.role === 'agent' && (user.store_access
              ? ' Store Access is active — open My Store in the sidebar to manage your bundle site.'
              : ' Contact Super Admin to enable Store Access for your account.')}
          </p>
        </div>
      ) : (
        <div className={`rounded-2xl border p-6 shadow-xs space-y-4 ${cardBg}`}>
          <h3 className="font-bold text-base">Apply to Become a BOSS_BUNDLE Agent</h3>
          <p className="text-xs text-slate-500">
            Non-Agents can buy bundles directly from BOSS_BUNDLE. Approved Agents receive access from the Super Admin to create their own bundle storefront from BOSS_BUNDLE, set custom selling prices, recruit sub-agents, and withdraw profits.
          </p>

          <form onSubmit={handleRequest} className="space-y-3 max-w-lg">
            <div>
              <label className="block text-xs font-semibold mb-1">Business / Brand Name</label>
              <input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Kwame Data Hub" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Preferred Store Name</label>
              <input value={requestedStoreName} onChange={(e) => setRequestedStoreName(e.target.value)} placeholder="e.g. Kwame_Bundles" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Notes for Super Admin (Optional)</label>
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800" />
            </div>
            <button type="submit" className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7c3aed] text-white font-bold text-xs cursor-pointer">
              Submit Agent Upgrade Request
            </button>
          </form>

          {info?.requests?.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <h4 className="text-xs font-bold text-slate-500 uppercase">Your Upgrade Requests</h4>
              {info.requests.map((r: any) => (
                <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex justify-between text-slate-700">
                  <div><b>{r.business_name}</b> — {r.requested_store_name || 'Agent Account'}</div>
                  <span className="font-bold text-blue-600">{r.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
