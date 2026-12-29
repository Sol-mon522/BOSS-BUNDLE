import React, { useEffect, useState } from 'react';
import {
  Shield,
  Users,
  Store,
  Package,
  ShoppingCart,
  CreditCard,
  Plug,
  Wallet,
  ArrowLeft,
  Play,
  Save,
  Plus,
  RefreshCw,
  LogOut,
  ExternalLink,
  Copy,
  AlertTriangle,
  Bell,
  RotateCcw,
  Wifi,
  Eye,
} from 'lucide-react';
import { api, formatDateTime, formatGHS, setToken } from '../lib/api';
import { NetworkMonitorStatus, User } from '../types';
import { NetworkStatusPopup } from '../components/NetworkStatusPopup';

type AdminTab =
  | 'overview'
  | 'users'
  | 'stores'
  | 'packages'
  | 'orders'
  | 'pending_failed'
  | 'withdrawals'
  | 'integrations';

export const AdminPortal: React.FC<{
  currentUser: User | null;
  onAuthenticated: (user: User) => void;
  onExitAdmin: () => void;
  onOpenStorefront: (slug: string) => void;
}> = ({ currentUser, onAuthenticated, onExitAdmin, onOpenStorefront }) => {
  const [tab, setTabState] = useState<AdminTab>(() => {
    try {
      const saved = sessionStorage.getItem('boss_bundle_admin_tab') as AdminTab | null;
      if (saved && ['overview', 'users', 'stores', 'packages', 'orders', 'pending_failed', 'withdrawals', 'integrations'].includes(saved)) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'overview';
  });
  function setTab(next: AdminTab) {
    setTabState(next);
    try {
      sessionStorage.setItem('boss_bundle_admin_tab', next);
    } catch {
      // ignore storage errors
    }
  }
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);

  // Admin Login state if not super_admin
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  // Data states
  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [upgrades, setUpgrades] = useState<any[]>([]);
  const [adminReferralCodes, setAdminReferralCodes] = useState<any[]>([]);
  const [newRefNote, setNewRefNote] = useState('');
  const [generatingRef, setGeneratingRef] = useState(false);
  const [stores, setStores] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [afaOrders, setAfaOrders] = useState<any[]>([]);
  const [manualPayments, setManualPayments] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [integrations, setIntegrations] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [networkStatus, setNetworkStatus] = useState<NetworkMonitorStatus | null>(null);
  const [refreshingNetStatus, setRefreshingNetStatus] = useState(false);
  const [previewNetPopupOpen, setPreviewNetPopupOpen] = useState(false);
  const [retryingOrderId, setRetryingOrderId] = useState<number | null>(null);
  const [refundingOrderId, setRefundingOrderId] = useState<number | null>(null);
  const [runningRetryQueue, setRunningRetryQueue] = useState(false);

  const [newPkg, setNewPkg] = useState({ network: 'MTN', volumeGb: '', supplierCost: '', basePrice: '', nonAgentPrice: '' });
  const [walletTarget, setWalletTarget] = useState<any>(null);
  const [walletAmount, setWalletAmount] = useState('');
  const [walletAction, setWalletAction] = useState<'credit' | 'debit'>('credit');
  const [walletNote, setWalletNote] = useState('Super Admin adjustment');

  // Test Order Endpoint modal state
  const [orderTestTarget, setOrderTestTarget] = useState<any>(null);
  const [orderTestNetwork, setOrderTestNetwork] = useState('MTN');
  const [orderTestVolume, setOrderTestVolume] = useState('1');
  const [orderTestPhone, setOrderTestPhone] = useState('0590000000');
  const [orderTestDryRun, setOrderTestDryRun] = useState(true);
  const [orderTestLoading, setOrderTestLoading] = useState(false);
  const [orderTestResult, setOrderTestResult] = useState<any>(null);

  // Messaging Test state
  const [msgTestEmail, setMsgTestEmail] = useState('');
  const [msgTestPhone, setMsgTestPhone] = useState('');
  const [msgTestEvent, setMsgTestEvent] = useState('welcome');
  const [msgTestSending, setMsgTestSending] = useState(false);

  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    baseUrl: '',
    endpointPath: '/orders',
    testEndpointPath: '',
    authType: 'bearer',
    authHeaderName: 'Authorization',
    apiKey: '',
    enabled: true,
  });

  function notify(msg: string, error = false) {
    setToast({ msg, error });
    setTimeout(() => setToast(null), 4000);
  }

  function copyLink(url: string) {
    navigator.clipboard.writeText(url);
    notify(`Copied: ${url}`);
  }

  async function loadAll() {
    if (!currentUser || currentUser.role !== 'super_admin') return;
    const [ov, us, up, st, pk, or, afa, mp, wd, cp, ig, nf, rc, ns] = await Promise.all([
      api('/api/admin/overview').catch(() => null),
      api<any>('/api/admin/users').catch(() => ({ users: [] })),
      api<any>('/api/admin/role-upgrades').catch(() => ({ requests: [] })),
      api<any>('/api/admin/stores').catch(() => ({ stores: [] })),
      api<any>('/api/admin/packages').catch(() => ({ packages: [] })),
      api<any>('/api/admin/orders').catch(() => ({ orders: [] })),
      api<any>('/api/admin/afa-orders').catch(() => ({ orders: [] })),
      api<any>('/api/admin/manual-payments').catch(() => ({ intents: [] })),
      api<any>('/api/admin/withdrawals').catch(() => ({ withdrawals: [] })),
      api<any>('/api/admin/complaints').catch(() => ({ complaints: [] })),
      api('/api/admin/integrations').catch(() => null),
      api<any>('/api/admin/notifications').catch(() => ({ notifications: [] })),
      api<any>('/api/admin/referral-codes').catch(() => ({ codes: [] })),
      api<NetworkMonitorStatus>('/api/network-status').catch(() => null),
    ]);
    if (ov) setOverview(ov);
    setUsers(us.users || []);
    setUpgrades(up.requests || []);
    setStores(st.stores || []);
    setPackages(pk.packages || []);
    setOrders(or.orders || []);
    setNotifications(nf?.notifications || ov?.notifications || []);
    setAdminReferralCodes(rc?.codes || []);
    if (ns) setNetworkStatus(ns);
    setAfaOrders(afa.orders || []);
    setManualPayments(mp.intents || []);
    setWithdrawals(wd.withdrawals || []);
    setComplaints(cp.complaints || []);
    if (ig) setIntegrations(ig);
  }

  useEffect(() => {
    loadAll().catch(() => {});
  }, [currentUser?.id, currentUser?.role]);

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await api<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      if (res.user.role !== 'super_admin') {
        setLoginError('This account does not have Super Admin privileges.');
        return;
      }
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setLoginError(err.message);
    }
  }

  if (!currentUser || currentUser.role !== 'super_admin') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-7 shadow-2xl text-white space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-400/30 text-amber-400 flex items-center justify-center">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight">BOSS_BUNDLE Super Admin</h1>
              <p className="text-xs text-slate-400">Monetization, Store Governance & API Hub</p>
            </div>
          </div>

          {currentUser && currentUser.role !== 'super_admin' && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
              Currently signed in as <b>{currentUser.email}</b> ({currentUser.role}). Sign in with a Super Admin account below.
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Super Admin Email or Username</label>
              <input
                type="text"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="boss@bossbundle.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
            {loginError && <div className="text-xs text-red-400 bg-red-950/50 border border-red-800 rounded-xl p-2.5">{loginError}</div>}
            <button type="submit" className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm cursor-pointer">
              Enter Super Admin Dashboard
            </button>
          </form>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full py-2 text-xs text-slate-400 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Return to Buyer / Agent Site
          </button>
        </div>
      </div>
    );
  }

  async function updateUserField(userId: number, payload: any) {
    try {
      await api(`/api/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      notify('User updated!');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function reviewUpgrade(id: number, decision: 'Approved' | 'Rejected') {
    try {
      await api(`/api/admin/role-upgrades/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, grantStoreAccess: true }),
      });
      notify(`Request ${decision.toLowerCase()}.`);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function adjustWallet(e: React.FormEvent) {
    e.preventDefault();
    if (!walletTarget) return;
    try {
      await api(`/api/admin/users/${walletTarget.id}/wallet`, {
        method: 'POST',
        body: JSON.stringify({ action: walletAction, amount: Number(walletAmount), note: walletNote }),
      });
      notify('Wallet updated!');
      setWalletTarget(null);
      setWalletAmount('');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function updateStore(storeId: number, payload: any) {
    try {
      await api(`/api/admin/stores/${storeId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      notify('Store status updated!');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function saveGateway(gw: any) {
    try {
      await api(`/api/admin/integrations/gateway/${gw.provider}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: gw.enabled, mode: gw.mode, config: gw.config }),
      });
      notify(`${gw.display_name} saved!`);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function testGateway(provider: string) {
    try {
      const res = await api<any>(`/api/admin/integrations/gateway/${provider}/test`, { method: 'POST' });
      notify(res.message, !res.ok);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function saveSupplier(sup: any) {
    try {
      await api(`/api/admin/integrations/supplier/${sup.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: sup.name,
          enabled: sup.enabled,
          baseUrl: sup.base_url,
          authType: sup.auth_type,
          authHeaderName: sup.auth_header_name,
          apiKey: sup.api_key,
          apiSecret: sup.api_secret,
          endpointPath: sup.endpoint_path,
          testEndpointPath: sup.test_endpoint_path || '',
          balanceEndpointPath: sup.balance_endpoint_path || '',
          httpMethod: sup.http_method,
          payloadTemplate: sup.payload_template,
          networkMap: sup.network_map,
        }),
      });
      notify('Supplier API saved!');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function testSupplier(sup: any) {
    try {
      // Send live form values directly (and persist them first) so unsaved edits are tested accurately
      await api(`/api/admin/integrations/supplier/${sup.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: sup.name,
          enabled: sup.enabled,
          baseUrl: sup.base_url,
          authType: sup.auth_type,
          authHeaderName: sup.auth_header_name,
          apiKey: sup.api_key,
          apiSecret: sup.api_secret,
          endpointPath: sup.endpoint_path,
          testEndpointPath: sup.test_endpoint_path || '',
          balanceEndpointPath: sup.balance_endpoint_path || '',
          httpMethod: sup.http_method,
          payloadTemplate: sup.payload_template,
          networkMap: sup.network_map,
        }),
      });
      const res = await api<any>(`/api/admin/integrations/supplier/${sup.id}/test`, {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: sup.base_url,
          authType: sup.auth_type,
          authHeaderName: sup.auth_header_name,
          apiKey: sup.api_key,
          apiSecret: sup.api_secret,
          endpointPath: sup.endpoint_path,
          testEndpointPath: sup.test_endpoint_path || '',
        }),
      });
      notify(res.message, !res.ok);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function runOrderEndpointTest(e: React.FormEvent) {
    e.preventDefault();
    if (!orderTestTarget) return;
    setOrderTestLoading(true);
    setOrderTestResult(null);
    try {
      // Persist current card edits first, then hit actual order endpoint
      await api(`/api/admin/integrations/supplier/${orderTestTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: orderTestTarget.name,
          enabled: orderTestTarget.enabled,
          baseUrl: orderTestTarget.base_url,
          authType: orderTestTarget.auth_type,
          authHeaderName: orderTestTarget.auth_header_name,
          apiKey: orderTestTarget.api_key,
          apiSecret: orderTestTarget.api_secret,
          endpointPath: orderTestTarget.endpoint_path,
          testEndpointPath: orderTestTarget.test_endpoint_path || '',
          balanceEndpointPath: orderTestTarget.balance_endpoint_path || '',
          httpMethod: orderTestTarget.http_method,
          payloadTemplate: orderTestTarget.payload_template,
          networkMap: orderTestTarget.network_map,
        }),
      });
      const res = await api<any>(`/api/admin/integrations/supplier/${orderTestTarget.id}/test-order`, {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: orderTestTarget.base_url,
          authType: orderTestTarget.auth_type,
          authHeaderName: orderTestTarget.auth_header_name,
          apiKey: orderTestTarget.api_key,
          apiSecret: orderTestTarget.api_secret,
          endpointPath: orderTestTarget.endpoint_path,
          httpMethod: orderTestTarget.http_method,
          payloadTemplate: orderTestTarget.payload_template,
          networkMap: orderTestTarget.network_map,
          network: orderTestNetwork,
          volumeGb: Number(orderTestVolume),
          beneficiaryPhone: orderTestPhone,
          dryRun: orderTestDryRun,
        }),
      });
      setOrderTestResult(res);
      notify(res.message, !res.ok);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    } finally {
      setOrderTestLoading(false);
    }
  }

  async function deleteSupplier(id: number) {
    try {
      await api(`/api/admin/integrations/supplier/${id}`, { method: 'DELETE' });
      notify('Supplier connector removed.');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function createSupplier(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/admin/integrations/supplier', { method: 'POST', body: JSON.stringify(newSupplier) });
      setShowNewSupplier(false);
      setNewSupplier({ name: '', baseUrl: '', endpointPath: '/orders', testEndpointPath: '', authType: 'bearer', authHeaderName: 'Authorization', apiKey: '', enabled: true });
      notify('New Supplier API added!');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function saveSettings(settingsObj: Record<string, string>) {
    try {
      await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settingsObj) });
      notify('Platform rules saved!');
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function handleExportBackup() {
    try {
      const data = await api<any>('/api/admin/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `boss-bundle-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Configuration backup downloaded!');
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  async function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await api('/api/admin/restore', { method: 'POST', body: JSON.stringify(parsed) });
      notify('Configuration backup restored!');
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Invalid backup file', true);
    } finally {
      e.target.value = '';
    }
  }

  const navItems: { id: AdminTab; label: string; icon: any; badge?: number }[] = [
    { id: 'overview', label: 'Monetization & Overview', icon: Shield },
    { id: 'users', label: 'Users & Agent Access', icon: Users },
    { id: 'stores', label: 'Agent Stores Control', icon: Store },
    { id: 'packages', label: 'Bundles & Margins', icon: Package },
    { id: 'orders', label: 'Orders & Fulfillment', icon: ShoppingCart },
    {
      id: 'pending_failed',
      label: 'Pending / Failed Orders',
      icon: AlertTriangle,
      badge: orders.filter((o) => ['Awaiting approval', 'Pending', 'Failed'].includes(o.status)).length,
    },
    { id: 'withdrawals', label: 'Withdrawals & Tickets', icon: Wallet },
    { id: 'integrations', label: 'Payment & API Hub', icon: Plug },
  ];

  const attentionOrders = orders.filter((o) =>
    ['Awaiting approval', 'Pending', 'Failed', 'Refunded'].includes(o.status)
  );
  const unreadNotifications = (notifications.length ? notifications : overview?.notifications || []).filter(
    (n: any) => !n.is_read
  );

  async function handleRetryOrder(orderId: number, orderCode: string) {
    setRetryingOrderId(orderId);
    try {
      const res = await api(`/api/admin/orders/${orderId}/retry`, { method: 'POST' });
      notify(`Order ${orderCode}: ${res.status} — ${res.response || 'Completed'}`);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
      loadAll();
    } finally {
      setRetryingOrderId(null);
    }
  }

  async function handleRefundOrder(orderId: number, orderCode: string) {
    setRefundingOrderId(orderId);
    try {
      const res = await api(`/api/admin/orders/${orderId}/refund`, { method: 'POST' });
      notify(`Order ${orderCode} marked Refunded via ${res.refundMethod || res.method || 'refund'} (${res.refundReference || res.reference || 'done'}).`);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    } finally {
      setRefundingOrderId(null);
    }
  }

  async function handleRunRetryQueue() {
    setRunningRetryQueue(true);
    try {
      const res = await api('/api/admin/orders/process-awaiting', { method: 'POST' });
      notify(`Queue checked ${res.checked || 0}: ${res.delivered || 0} delivered, ${res.retried || 0} still awaiting, ${res.refunded || 0} refunded.`);
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    } finally {
      setRunningRetryQueue(false);
    }
  }

  async function refreshNetworkMonitor(force = true) {
    setRefreshingNetStatus(true);
    try {
      const ns = await api<NetworkMonitorStatus>(`/api/network-status${force ? '?refresh=1' : ''}`);
      setNetworkStatus(ns);
      notify(`Live OrderMart check complete: ${ns.overallStatus.toUpperCase()}${ns.supplierSpeedNotice ? ` (${ns.supplierSpeedNotice})` : ''}`);
    } catch (err: any) {
      notify(err.message, true);
    } finally {
      setRefreshingNetStatus(false);
    }
  }

  async function handleMarkNotificationsRead() {
    try {
      await api('/api/admin/notifications/read', { method: 'POST', body: JSON.stringify({}) });
      loadAll();
    } catch (err: any) {
      notify(err.message, true);
    }
  }

  const origin = window.location.origin;

  return (
    <div className="min-h-screen bg-[#f4f6fb] flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 bg-slate-900 text-white shrink-0 flex flex-col">
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="font-black text-sm tracking-tight">BOSS_BUNDLE</div>
            <div className="text-[11px] text-amber-400 font-bold">SUPER ADMIN</div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                tab === item.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <item.icon className="w-4 h-4 shrink-0" />
                {item.label}
              </span>
              {Number(item.badge || 0) > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${tab === item.id ? 'bg-slate-950 text-amber-400' : 'bg-amber-500 text-slate-950'}`}>
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <button
            onClick={() => { setToken(null); window.location.href = '/'; }}
            className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Switch to Buyer / Agent
          </button>
        </div>
      </aside>

      <main className="flex-1 p-5 lg:p-8 overflow-y-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
            <p className="text-xs text-slate-500">
              Signed in as <b>{currentUser.email}</b> (Platform Owner — Management & Monetization Only)
            </p>
          </div>
          <button onClick={() => loadAll()} className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Data
          </button>
        </div>

        {toast && (
          <div className={`p-3.5 rounded-xl text-xs font-bold border ${toast.error ? 'bg-red-50 border-red-200 text-red-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
            {toast.msg}
          </div>
        )}

        {(unreadNotifications.length > 0 || (overview?.queues?.awaitingApprovalOrders || 0) > 0) && (
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-900 font-extrabold text-sm">
                <Bell className="w-4 h-4 text-amber-600" />
                <span>
                  Admin Attention Needed
                  {overview?.queues?.awaitingApprovalOrders > 0 && ` • ${overview.queues.awaitingApprovalOrders} order(s) awaiting MTN approval`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setTab('pending_failed')}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                >
                  Open Pending / Failed Orders
                </button>
                {unreadNotifications.length > 0 && (
                  <button
                    onClick={handleMarkNotificationsRead}
                    className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
                  >
                    Mark Alerts Read ({unreadNotifications.length})
                  </button>
                )}
              </div>
            </div>
            {unreadNotifications.slice(0, 3).map((n: any) => (
              <div key={n.id} className="text-xs text-amber-900 bg-white/80 border border-amber-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b>{n.title}:</b> {n.message}
                </span>
                <span className="text-[11px] text-amber-700 font-mono">{n.order_code || formatDateTime(n.created_at)}</span>
              </div>
            ))}
          </div>
        )}

        {/* PENDING / FAILED ORDERS TAB */}
        {tab === 'pending_failed' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-black text-base text-slate-900">Pending, Awaiting Approval, Failed & Refunded Orders</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Orders skipped by OrderMart (&quot;Not approved yet, left out&quot;) cost GHS 0.00 on your balance, auto-retry every 10 minutes for up to 24 hours, and auto-refund after 24 hours if still undelivered.
                </p>
              </div>
              <button
                onClick={handleRunRetryQueue}
                disabled={runningRetryQueue}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${runningRetryQueue ? 'animate-spin' : ''}`} />
                {runningRetryQueue ? 'Checking Queue...' : 'Process Auto-Retry Queue Now'}
              </button>
            </div>

            {attentionOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                No pending, awaiting approval, failed, or refunded orders right now.
              </div>
            ) : (
              <div className="space-y-3">
                {attentionOrders.map((o) => {
                  const deadlineMs = o.created_at ? new Date(o.created_at).getTime() + 24 * 60 * 60 * 1000 : null;
                  return (
                    <div key={o.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-black text-sm text-slate-900">{o.order_code}</span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                                o.status === 'Awaiting approval'
                                  ? 'bg-amber-100 text-amber-800'
                                  : o.status === 'Refunded'
                                    ? 'bg-purple-100 text-purple-800'
                                    : o.status === 'Failed'
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {o.status}
                            </span>
                            <span className="text-xs font-bold text-slate-600">{o.network} • {o.package_label}</span>
                          </div>
                          <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                            <span>Beneficiary: <b className="font-mono">{o.beneficiary_phone}</b></span>
                            <span>Buyer: <b>{o.user_email || o.buyer_email}</b></span>
                            <span>Paid: <b>{formatGHS(o.sale_price)}</b> ({o.payment_method})</span>
                            <span>Supplier Cost: <b>{formatGHS(o.supplier_cost || 0)}</b></span>
                            <span>Retries: <b>{o.retry_count || 0}</b></span>
                            {o.next_retry_at && o.status === 'Awaiting approval' && (
                              <span>Next Auto-Retry: <b>{formatDateTime(o.next_retry_at)}</b></span>
                            )}
                            {deadlineMs && o.status === 'Awaiting approval' && (
                              <span>24h Refund Cutoff: <b>{formatDateTime(new Date(deadlineMs).toISOString())}</b></span>
                            )}
                            {o.refund_method && (
                              <span>Refunded via <b>{o.refund_method}</b> ({o.refund_reference})</span>
                            )}
                          </div>
                          {o.customer_notice && (
                            <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 inline-block">
                              Customer message: {o.customer_notice}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {['Awaiting approval', 'Pending'].includes(o.status) && (
                            <button
                              onClick={() => handleRetryOrder(o.id, o.order_code)}
                              disabled={retryingOrderId === o.id}
                              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className={`w-3.5 h-3.5 ${retryingOrderId === o.id ? 'animate-spin' : ''}`} />
                              {retryingOrderId === o.id ? 'Retrying...' : 'Retry order'}
                            </button>
                          )}
                          {!['Delivered', 'Refunded'].includes(o.status) && (
                            <button
                              onClick={() => handleRefundOrder(o.id, o.order_code)}
                              disabled={refundingOrderId === o.id}
                              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {refundingOrderId === o.id ? 'Refunding...' : 'Refund Customer'}
                            </button>
                          )}
                          {o.status !== 'Delivered' && o.status !== 'Refunded' && (
                            <button
                              onClick={() =>
                                api(`/api/admin/orders/${o.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: 'Delivered' }),
                                }).then(() => {
                                  notify(`Marked ${o.order_code} Delivered`);
                                  loadAll();
                                })
                              }
                              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                            >
                              Mark Delivered
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                          Raw Vendor Response ({o.fulfillment_source || 'Unknown'})
                        </div>
                        <pre className="bg-slate-950 text-slate-100 rounded-xl p-3 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap break-all">
                          {o.fulfillment_response || 'No raw vendor response recorded.'}
                        </pre>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* OVERVIEW & MONETIZATION TAB */}
        {tab === 'overview' && overview && (
          <div className="space-y-6">
            {/* Portal Links Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="font-bold text-sm text-slate-900">BOSS_BUNDLE Role Portal Links</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-amber-900">Super Admin Link</div>
                    <div className="font-mono text-[11px] truncate text-amber-700">{origin}/admin</div>
                  </div>
                  <button onClick={() => copyLink(`${origin}/admin`)} className="p-2 rounded-lg bg-amber-500 text-slate-950 cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-blue-900">Non-Agent (Buyer) Link</div>
                    <div className="font-mono text-[11px] truncate text-blue-700">{origin}/</div>
                  </div>
                  <button onClick={() => copyLink(`${origin}/`)} className="p-2 rounded-lg bg-blue-600 text-white cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>
                </div>
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-purple-900">Agent Registration / Portal Link</div>
                    <div className="font-mono text-[11px] truncate text-purple-700">{origin}/agent</div>
                  </div>
                  <button onClick={() => copyLink(`${origin}/agent`)} className="p-2 rounded-lg bg-purple-600 text-white cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>

            {/* Monetization Hero */}
            <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 rounded-2xl p-6 text-white shadow-md grid grid-cols-1 md:grid-cols-4 gap-5">
              <div>
                <p className="text-xs text-amber-300 font-bold uppercase tracking-wider">Total Monetization</p>
                <p className="text-3xl font-black mt-1">{formatGHS(overview.monetization?.totalMonetization || 0)}</p>
                <p className="text-[11px] text-slate-300 mt-1">Net bundle profit + AFA + withdrawal fees</p>
              </div>
              <div>
                <p className="text-xs text-slate-300">Net Bundle Profit</p>
                <p className="text-2xl font-black mt-1 text-emerald-400">{formatGHS(overview.orders.netPlatformProfit || 0)}</p>
                <p className="text-[11px] text-slate-400 mt-1">Supplier Cost: {formatGHS(overview.orders.supplierCost || 0)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-300">AFA & Withdrawal Fees</p>
                <p className="text-2xl font-black mt-1 text-sky-300">
                  {formatGHS((overview.monetization?.afaRevenue || 0) + (overview.monetization?.withdrawalFees || 0))}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">Withdrawal Fee: {overview.monetization?.withdrawalFeePct ?? 0}%</p>
              </div>
              <div className="flex flex-col justify-center">
                <button
                  onClick={() => setTab('integrations')}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
                >
                  Configure Monetization & APIs
                </button>
              </div>
            </div>

            {networkStatus && (
              <div className={`rounded-2xl border p-4 space-y-2.5 ${networkStatus.hasAlert ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wifi className={`w-4 h-4 ${networkStatus.hasAlert ? 'text-amber-700' : 'text-emerald-700'}`} />
                    <span className="font-black text-sm">
                      Live OrderMart &amp; Telecom Monitor — {networkStatus.overallStatus.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => refreshNetworkMonitor(true)}
                      disabled={refreshingNetStatus}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshingNetStatus ? 'animate-spin' : ''}`} />
                      {refreshingNetStatus ? 'Checking...' : 'Check OrderMart Now'}
                    </button>
                    {networkStatus.hasAlert && (
                      <button
                        type="button"
                        onClick={() => setPreviewNetPopupOpen(true)}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> Preview Login Popup
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {['MTN', 'TELECEL', 'AT - iShare', 'AT - BigTime'].map((net) => {
                    const st = networkStatus.networks?.[net];
                    const healthy = !st || st.status === 'operational';
                    return (
                      <span
                        key={net}
                        className={`px-2.5 py-1 rounded-full font-bold border ${
                          healthy
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                            : 'bg-amber-200/70 text-amber-950 border-amber-400'
                        }`}
                      >
                        {net}: {st?.label || 'Normal Speed'}
                      </span>
                    );
                  })}
                </div>
                {networkStatus.adminDetails && (
                  <p className="text-[11px] font-medium opacity-85">
                    Supplier signal: {networkStatus.adminDetails}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs text-slate-500">Total Platform Orders</p>
                <p className="text-3xl font-black mt-1">{overview.orders.total}</p>
                <p className="text-xs text-emerald-600 mt-1">{overview.orders.delivered} delivered</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs text-slate-500">Gross Bundle Sales</p>
                <p className="text-3xl font-black mt-1 text-blue-600">{formatGHS(overview.orders.grossSales)}</p>
                <p className="text-xs text-slate-400 mt-1">Agent profit: {formatGHS(overview.orders.agentCommissions)}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs text-slate-500">Agents / Non-Agents</p>
                <p className="text-3xl font-black mt-1">{overview.users.agents} / {overview.users.nonAgents}</p>
                <p className="text-xs text-purple-600 mt-1">{overview.queues.activeStores} active stores</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-xs text-slate-500">Total Wallet Float</p>
                <p className="text-3xl font-black mt-1 text-emerald-600">{formatGHS(overview.users.totalWalletFloat)}</p>
                <p className="text-xs text-amber-600 mt-1">{overview.queues.pendingUpgrades} pending approvals</p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <button onClick={() => setTab('users')} className="bg-white rounded-2xl border border-slate-200 p-4 text-left hover:border-blue-400 cursor-pointer">
                <div className="text-xs text-slate-500">Pending Agent / Store Requests</div>
                <div className="text-xl font-black text-blue-600 mt-1">{overview.queues.pendingUpgrades}</div>
              </button>
              <button onClick={() => setTab('withdrawals')} className="bg-white rounded-2xl border border-slate-200 p-4 text-left hover:border-blue-400 cursor-pointer">
                <div className="text-xs text-slate-500">Pending Withdrawals</div>
                <div className="text-xl font-black text-amber-600 mt-1">{overview.queues.pendingWithdrawals}</div>
              </button>
              <button onClick={() => setTab('integrations')} className="bg-white rounded-2xl border border-slate-200 p-4 text-left hover:border-blue-400 cursor-pointer">
                <div className="text-xs text-slate-500">Ghana MoMo Auto-Confirm</div>
                <div className="text-sm font-black text-purple-600 mt-1">Paystack / Hubtel Webhooks</div>
              </button>
              <button onClick={() => setTab('withdrawals')} className="bg-white rounded-2xl border border-slate-200 p-4 text-left hover:border-blue-400 cursor-pointer">
                <div className="text-xs text-slate-500">Open Complaints</div>
                <div className="text-xl font-black text-red-600 mt-1">{overview.queues.openComplaints}</div>
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-sm">Recent Platform Orders</div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr><th className="px-4 py-3">Order</th><th className="px-4 py-3">Package</th><th className="px-4 py-3">Phone</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th></tr>
                </thead>
                <tbody>
                  {overview.recentOrders.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No orders placed on your site yet.</td></tr>
                  ) : (
                    overview.recentOrders.map((o: any) => (
                      <tr key={o.id} className="border-t border-slate-100">
                        <td className="px-4 py-3 font-mono font-bold">{o.order_code}</td>
                        <td className="px-4 py-3">{o.network} {o.package_label}</td>
                        <td className="px-4 py-3">{o.beneficiary_phone}</td>
                        <td className="px-4 py-3 font-bold">{formatGHS(o.sale_price)}</td>
                        <td className="px-4 py-3 font-semibold">{o.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* USERS & AGENT ACCESS TAB */}
        {tab === 'users' && (
          <div className="space-y-6">
            {upgrades.filter((r) => r.status === 'Pending').length > 0 && (
              <div className="bg-white rounded-2xl border border-amber-200 p-5 space-y-3">
                <h3 className="font-bold text-sm text-amber-800">Pending Agent & Store Access Requests</h3>
                {upgrades.filter((r) => r.status === 'Pending').map((r) => (
                  <div key={r.id} className="p-3 rounded-xl bg-amber-50 border border-amber-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <b>{r.first_name} {r.last_name}</b> ({r.email}) — Business: <b>{r.business_name}</b>
                      {r.requested_store_name && <span className="ml-2 text-slate-600">Requested Store: {r.requested_store_name}</span>}
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => reviewUpgrade(r.id, 'Approved')} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Approve + Grant Store</button>
                      <button onClick={() => reviewUpgrade(r.id, 'Rejected')} className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold cursor-pointer">Reject</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="bg-white rounded-2xl border border-purple-200 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-purple-900">Agent Referral Code Generator</h3>
                  <p className="text-xs text-slate-500">
                    New agents require a referral code from an existing agent (or Super Admin starter code). Generate & share codes below.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={newRefNote}
                    onChange={(e) => setNewRefNote(e.target.value)}
                    placeholder="Optional note (e.g. Starter agent)"
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                  />
                  <button
                    disabled={generatingRef}
                    onClick={async () => {
                      setGeneratingRef(true);
                      try {
                        const res = await api<any>('/api/admin/referral-codes', {
                          method: 'POST',
                          body: JSON.stringify({ note: newRefNote }),
                        });
                        setNewRefNote('');
                        notify(`Generated Agent Referral Code: ${res.referralCode}`);
                        loadAll();
                      } catch (err: any) {
                        notify(err.message, true);
                      } finally {
                        setGeneratingRef(false);
                      }
                    }}
                    className="px-4 py-1.5 rounded-xl bg-purple-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {generatingRef ? 'Generating...' : '+ Generate Agent Code'}
                  </button>
                </div>
              </div>

              {adminReferralCodes.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                  {adminReferralCodes.slice(0, 12).map((c: any) => (
                    <div key={c.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-mono font-black text-purple-700">{c.code}</span>
                        <span className="ml-2 text-slate-500">by @{c.creator_username}</span>
                        {c.note && <span className="ml-1 text-slate-400">({c.note})</span>}
                        <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                          {c.status === 'used' ? `Used by @${c.used_by_username}` : c.status}
                        </span>
                      </div>
                      {c.status === 'active' && (
                        <button
                          onClick={() => copyLink(c.code)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
                        >
                          Copy
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-sm">All Users & Agents</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Wallet</th>
                      <th className="px-4 py-3">Store Access</th>
                      <th className="px-4 py-3">API Access</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{u.first_name} {u.last_name} (@{u.username})</div>
                          <div className="text-slate-400">{u.email} • {u.phone}</div>
                        </td>
                        <td className="px-4 py-3">
                          {u.role === 'super_admin' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">SUPER ADMIN</span>
                          ) : (
                            <select
                              value={u.role}
                              onChange={(e) => updateUserField(u.id, { role: e.target.value })}
                              className="px-2 py-1 rounded-lg border border-slate-200 font-bold"
                            >
                              <option value="user">Non-Agent</option>
                              <option value="agent">Agent</option>
                              <option value="super_admin">Super Admin</option>
                            </select>
                          )}
                        </td>
                        <td className="px-4 py-3 font-bold">{formatGHS(u.wallet_balance)}</td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => updateUserField(u.id, { storeAccess: !u.store_access })}
                            className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                              u.store_access ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {u.store_access ? 'Granted' : 'Locked'}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => updateUserField(u.id, { apiAccess: !u.api_access })}
                            className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                              u.api_access ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {u.api_access ? 'Enabled' : 'Off'}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            disabled={u.role === 'super_admin'}
                            onClick={() => updateUserField(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}
                            className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                              u.status === 'active' ? 'bg-blue-50 text-blue-700' : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {u.status}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => setWalletTarget(u)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
                          >
                            Wallet +/-
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* AGENT STORES CONTROL TAB */}
        {tab === 'stores' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 font-bold text-sm">Agent Bundle Sites Controlled by Super Admin</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Store Name & Link</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3">Buy Code</th>
                    <th className="px-4 py-3">Sales</th>
                    <th className="px-4 py-3">Agent Profit</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Admin Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stores.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No agent stores created yet.</td></tr>
                  ) : (
                    stores.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{s.store_name}</div>
                          <button onClick={() => onOpenStorefront(s.slug)} className="text-blue-600 hover:underline flex items-center gap-1 cursor-pointer">
                            /store/{s.slug} <ExternalLink className="w-3 h-3" />
                          </button>
                        </td>
                        <td className="px-4 py-3">{s.username} ({s.email})</td>
                        <td className="px-4 py-3 font-mono font-bold">{s.buy_code}</td>
                        <td className="px-4 py-3">{s.total_orders} ({formatGHS(s.gross_sales)})</td>
                        <td className="px-4 py-3 font-bold text-emerald-600">{formatGHS(s.agent_earnings)}</td>
                        <td className="px-4 py-3 font-bold uppercase">{s.admin_approved ? s.status : 'pending_approval'}</td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1.5">
                            <button onClick={() => updateStore(s.id, { status: 'active', adminApproved: true })} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Approve / Active</button>
                            <button onClick={() => updateStore(s.id, { status: 'paused', adminApproved: true })} className="px-2.5 py-1 rounded-lg bg-amber-500 text-white font-bold cursor-pointer">Pause</button>
                            <button onClick={() => updateStore(s.id, { status: 'disabled', adminApproved: false })} className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold cursor-pointer">Disable</button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PACKAGES & MARGINS TAB */}
        {tab === 'packages' && (
          <div className="space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api('/api/admin/packages', { method: 'POST', body: JSON.stringify(newPkg) });
                setNewPkg({ network: 'MTN', volumeGb: '', supplierCost: '', basePrice: '', nonAgentPrice: '' });
                notify('Package added!');
                loadAll();
              }}
              className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-end gap-3"
            >
              <div>
                <label className="block text-xs font-semibold mb-1">Network</label>
                <select value={newPkg.network} onChange={(e) => setNewPkg({ ...newPkg, network: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                  <option value="AT - iShare">AT - iShare</option>
                  <option value="TELECEL">TELECEL</option>
                  <option value="MTN">MTN</option>
                  <option value="AT - BigTime">AT - BigTime</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Volume (GB)</label>
                <input required type="number" value={newPkg.volumeGb} onChange={(e) => setNewPkg({ ...newPkg, volumeGb: e.target.value })} className="w-24 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Supplier Cost</label>
                <input type="number" step="0.01" value={newPkg.supplierCost} onChange={(e) => setNewPkg({ ...newPkg, supplierCost: e.target.value })} placeholder="Auto" className="w-24 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Agent Base Price</label>
                <input required type="number" step="0.01" value={newPkg.basePrice} onChange={(e) => setNewPkg({ ...newPkg, basePrice: e.target.value })} className="w-28 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Non-Agent Price</label>
                <input required type="number" step="0.01" value={newPkg.nonAgentPrice} onChange={(e) => setNewPkg({ ...newPkg, nonAgentPrice: e.target.value })} className="w-28 px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Package
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto max-h-[550px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase sticky top-0">
                    <tr><th className="px-4 py-3">Network</th><th className="px-4 py-3">Bundle</th><th className="px-4 py-3">Supplier Cost</th><th className="px-4 py-3">Agent Base Price</th><th className="px-4 py-3">Non-Agent Price</th><th className="px-4 py-3">Admin Margin</th><th className="px-4 py-3">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {packages.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-semibold">{p.network}</td>
                        <td className="px-4 py-2.5 font-bold">{p.label}</td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            step="0.01"
                            defaultValue={p.supplier_cost}
                            onBlur={(e) => api(`/api/admin/packages/${p.id}`, { method: 'PATCH', body: JSON.stringify({ supplierCost: Number(e.target.value) }) }).then(() => notify('Supplier cost updated'))}
                            className="w-22 px-2 py-1 rounded-lg border border-slate-200 font-bold"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            step="0.01"
                            defaultValue={p.base_price}
                            onBlur={(e) => api(`/api/admin/packages/${p.id}`, { method: 'PATCH', body: JSON.stringify({ basePrice: Number(e.target.value) }) }).then(() => notify('Price updated'))}
                            className="w-24 px-2 py-1 rounded-lg border border-slate-200 font-bold"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            step="0.01"
                            defaultValue={p.non_agent_price}
                            onBlur={(e) => api(`/api/admin/packages/${p.id}`, { method: 'PATCH', body: JSON.stringify({ nonAgentPrice: Number(e.target.value) }) }).then(() => notify('Price updated'))}
                            className="w-24 px-2 py-1 rounded-lg border border-slate-200 font-bold"
                          />
                        </td>
                        <td className="px-4 py-2.5 font-bold text-emerald-600">
                          +{formatGHS(Math.max(0, Number(p.base_price) - Number(p.supplier_cost || 0)))}
                        </td>
                        <td className="px-4 py-2.5">
                          <button
                            onClick={() => api(`/api/admin/packages/${p.id}`, { method: 'PATCH', body: JSON.stringify({ active: !p.active }) }).then(() => loadAll())}
                            className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${p.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                          >
                            {p.active ? 'Active' : 'Disabled'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ORDERS & FULFILLMENT TAB */}
        {tab === 'orders' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-sm">All Bundle Orders</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr><th className="px-4 py-3">Order</th><th className="px-4 py-3">Buyer / Store</th><th className="px-4 py-3">Bundle</th><th className="px-4 py-3">Phone</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No orders yet.</td></tr>
                    ) : (
                      orders.map((o) => (
                        <tr key={o.id}>
                          <td className="px-4 py-3 font-mono font-bold">{o.order_code}</td>
                          <td className="px-4 py-3">{o.user_email || o.buyer_email || 'Guest'} {o.store_name && <span className="text-purple-600 font-semibold">({o.store_name})</span>}</td>
                          <td className="px-4 py-3 font-bold">{o.network} {o.package_label}</td>
                          <td className="px-4 py-3">{o.beneficiary_phone}</td>
                          <td className="px-4 py-3 font-bold">{formatGHS(o.sale_price)}</td>
                          <td className="px-4 py-3">
                            <select
                              value={o.status}
                              onChange={async (e) => {
                                await api(`/api/admin/orders/${o.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) });
                                notify('Order status updated');
                                loadAll();
                              }}
                              className="px-2 py-1 rounded-lg border border-slate-200 font-bold"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Processing">Processing</option>
                              <option value="Delivered">Delivered</option>
                              <option value="Failed">Failed (Auto-Refund Wallet)</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              onClick={async () => {
                                await api(`/api/admin/orders/${o.id}/dispatch`, { method: 'POST' });
                                notify('Dispatched to configured fulfillment handler.');
                                loadAll();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
                            >
                              Dispatch API
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {afaOrders.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="p-4 border-b border-slate-100 font-bold text-sm">AFA Registrations</div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr><th className="px-4 py-3">Order</th><th className="px-4 py-3">Applicant</th><th className="px-4 py-3">ID / DOB</th><th className="px-4 py-3">Status</th></tr>
                  </thead>
                  <tbody>
                    {afaOrders.map((a) => (
                      <tr key={a.id} className="border-t border-slate-100">
                        <td className="px-4 py-3 font-mono font-bold">{a.order_code}</td>
                        <td className="px-4 py-3">{a.full_name} ({a.phone})</td>
                        <td className="px-4 py-3">{a.id_number} • {a.dob}</td>
                        <td className="px-4 py-3">
                          <select
                            value={a.status}
                            onChange={async (e) => {
                              await api(`/api/admin/afa-orders/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) });
                              loadAll();
                            }}
                            className="px-2 py-1 rounded-lg border border-slate-200 font-bold"
                          >
                            <option value="Pending">Pending</option>
                            <option value="Processing">Processing</option>
                            <option value="Delivered">Delivered</option>
                            <option value="Cancelled">Cancelled</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* WITHDRAWALS & COMPLAINTS TAB */}
        {tab === 'withdrawals' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-sm">Agent Withdrawal Requests</div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr><th className="px-4 py-3">Agent</th><th className="px-4 py-3">Type / Destination</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
                </thead>
                <tbody>
                  {withdrawals.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No withdrawal requests.</td></tr>
                  ) : (
                    withdrawals.map((w) => (
                      <tr key={w.id} className="border-t border-slate-100">
                        <td className="px-4 py-3 font-bold">{w.username} ({w.email})</td>
                        <td className="px-4 py-3">{w.withdrawal_type} {w.momo_number && `— ${w.momo_network} ${w.momo_number}`}</td>
                        <td className="px-4 py-3 font-bold">{formatGHS(w.amount)}</td>
                        <td className="px-4 py-3 font-semibold">{w.status}</td>
                        <td className="px-4 py-3 flex gap-1.5">
                          <button onClick={() => api(`/api/admin/withdrawals/${w.id}/review`, { method: 'POST', body: JSON.stringify({ status: 'Paid' }) }).then(() => { notify('Marked Paid'); loadAll(); })} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Mark Paid</button>
                          <button onClick={() => api(`/api/admin/withdrawals/${w.id}/review`, { method: 'POST', body: JSON.stringify({ status: 'Rejected' }) }).then(() => { notify('Rejected'); loadAll(); })} className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold cursor-pointer">Reject</button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-sm">User Complaints</div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr><th className="px-4 py-3">Ticket</th><th className="px-4 py-3">User</th><th className="px-4 py-3">Message</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Resolve</th></tr>
                </thead>
                <tbody>
                  {complaints.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No complaints yet.</td></tr>
                  ) : (
                    complaints.map((c) => (
                      <tr key={c.id} className="border-t border-slate-100">
                        <td className="px-4 py-3 font-mono font-bold">{c.ticket_number}</td>
                        <td className="px-4 py-3">{c.user_email}</td>
                        <td className="px-4 py-3"><b>{c.subject}</b>: {c.message}</td>
                        <td className="px-4 py-3 font-semibold">{c.status}</td>
                        <td className="px-4 py-3">
                          <button
                            onClick={async () => {
                              const reply = prompt('Enter admin response:', c.admin_reply || 'Resolved by support.') ?? '';
                              await api(`/api/admin/complaints/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Resolved', adminReply: reply }) });
                              notify('Complaint resolved');
                              loadAll();
                            }}
                            className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
                          >
                            Reply & Resolve
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PAYMENT & SUPPLIER API HUB TAB */}
        {tab === 'integrations' && integrations && (
          <div className="space-y-6">
            {(!overview?.runtimeInfo?.hasPersistentDbPath || !overview?.runtimeInfo?.hasOrderMartEnvKey) && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
                <div className="font-black text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  Permanent Key Storage (Render Environment Variables &amp; Config Backup)
                </div>
                <p className="leading-relaxed">
                  Render&apos;s free plan resets its local database file whenever new updates deploy or the server restarts. To keep your <b>OrderMart</b>, <b>Paystack</b>, and <b>Hubtel</b> API keys permanently across every refresh and deploy, add them in <b>Render Dashboard → Your Service → Environment</b>: <code>ORDERMART_API_KEY</code>, <code>PAYSTACK_SECRET_KEY</code>, <code>PAYSTACK_PUBLIC_KEY</code>, <code>HUBTEL_CLIENT_ID</code>, <code>HUBTEL_CLIENT_SECRET</code>, <code>HUBTEL_MERCHANT_ACCOUNT</code>.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className={`px-2 py-0.5 rounded-full font-bold ${overview?.runtimeInfo?.hasOrderMartEnvKey ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>
                    ORDERMART_API_KEY Env: {overview?.runtimeInfo?.hasOrderMartEnvKey ? 'Active' : 'Not set in Render Env'}
                  </span>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
                  >
                    Download Config Backup (.json)
                  </button>
                  <label className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold cursor-pointer">
                    Restore Backup (.json)
                    <input type="file" accept="application/json" onChange={handleImportBackup} className="hidden" />
                  </label>
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h3 className="font-bold text-sm flex items-center gap-2"><Shield className="w-4 h-4 text-blue-600" /> Monetization & Store Governance Rules</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Fulfillment Mode</label>
                  <select
                    value={integrations.settings.fulfillment_mode}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, fulfillment_mode: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="auto">Auto (Active Supplier API if enabled, else Sandbox)</option>
                    <option value="api">Connected Supplier API (Live Auto-Fulfill)</option>
                    <option value="sandbox">Sandbox Auto-Deliver (Test Only)</option>
                    <option value="manual">Manual Super Admin Queue</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Auto-Grant Store Access on Agent Signup</label>
                  <select
                    value={integrations.settings.auto_grant_agent_store || 'false'}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, auto_grant_agent_store: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="false">No (Super Admin must grant Store Access)</option>
                    <option value="true">Yes (Automatic upon Agent registration)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Require Approval for New Stores</label>
                  <select
                    value={integrations.settings.require_store_approval}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, require_store_approval: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="false">No (Instant once store_access is granted)</option>
                    <option value="true">Yes (Super Admin approves each store)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Max Agent Markup (%)</label>
                  <input
                    type="number"
                    value={integrations.settings.max_agent_markup_pct}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, max_agent_markup_pct: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Withdrawal Maturity Goal (GHS)</label>
                  <input
                    type="number"
                    value={integrations.settings.withdrawal_maturity_goal}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, withdrawal_maturity_goal: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Withdrawal Fee (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={integrations.settings.withdrawal_fee_pct || '2.0'}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, withdrawal_fee_pct: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">MTN AFA Registration Fee (GHS)</label>
                  <input
                    type="number"
                    value={integrations.settings.afa_price}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, afa_price: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">WhatsApp Updates Channel URL / Number (0536072060)</label>
                  <input
                    value={integrations.settings.community_whatsapp_url}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, community_whatsapp_url: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Admin MoMo Network (Settlement / Payout)</label>
                  <select
                    value={integrations.settings.momo_network || 'MTN MoMo'}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, momo_network: e.target.value } })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Telecel Cash">Telecel Cash</option>
                    <option value="AT Money">AT Money</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Admin MoMo Number</label>
                  <input
                    value={integrations.settings.momo_number || ''}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, momo_number: e.target.value } })}
                    placeholder="Enter your MoMo number (e.g. 024xxxxxxx)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Admin MoMo Account Name</label>
                  <input
                    value={integrations.settings.momo_account_name || ''}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, momo_account_name: e.target.value } })}
                    placeholder="Enter registered MoMo account name"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block font-semibold mb-1">Top Scrolling Announcement Ticker (Shown on all pages)</label>
                  <input
                    value={integrations.settings.ticker_text || ''}
                    onChange={(e) => setIntegrations({ ...integrations, settings: { ...integrations.settings, ticker_text: e.target.value } })}
                    placeholder="Welcome to BOSS_BUNDLE! Fast non-expiry bundles, instant MoMo checkout & live order tracking..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              <button
                onClick={() => saveSettings(integrations.settings)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Platform Rules
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm flex items-center gap-2 text-slate-900">
                    <Wifi className="w-4 h-4 text-amber-600" /> OrderMart &amp; Telecom Status Popup Monitor
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Automatically monitors OrderMart ({networkStatus?.supplierOrigin || 'https://ordermartgh.com'}) and telecom bundle availability. Whenever delays, maintenance, or vendor problems occur, customers &amp; agents see an understanding notice popup right after logging in.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => refreshNetworkMonitor(true)}
                    disabled={refreshingNetStatus}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingNetStatus ? 'animate-spin' : ''}`} />
                    {refreshingNetStatus ? 'Checking...' : 'Check OrderMart Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewNetPopupOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" /> Preview Popup
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Monitor Mode</label>
                  <select
                    value={integrations.settings.network_monitor_mode || 'auto'}
                    onChange={(e) =>
                      setIntegrations({
                        ...integrations,
                        settings: { ...integrations.settings, network_monitor_mode: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="auto">Auto-Monitor OrderMart &amp; Telecoms (Recommended)</option>
                    <option value="manual_delayed">Force Popup: Telecom Delays</option>
                    <option value="manual_maintenance">Force Popup: Telecom Maintenance</option>
                    <option value="manual_outage">Force Popup: Network / Supplier Outage</option>
                    <option value="disabled">Disable Customer Popup</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Manual Affected Networks (when forced)</label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {['MTN', 'TELECEL', 'AT - iShare', 'AT - BigTime'].map((net) => {
                      const currentList = String(integrations.settings.network_monitor_networks || '')
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean);
                      const checked = currentList.includes(net);
                      return (
                        <label key={net} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer text-[11px] font-bold">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...currentList, net]
                                : currentList.filter((item) => item !== net);
                              setIntegrations({
                                ...integrations,
                                settings: { ...integrations.settings, network_monitor_networks: next.join(',') },
                              });
                            }}
                          />
                          {net}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Custom Popup Message (Optional)</label>
                  <input
                    value={integrations.settings.network_monitor_custom_message || ''}
                    onChange={(e) =>
                      setIntegrations({
                        ...integrations,
                        settings: { ...integrations.settings, network_monitor_custom_message: e.target.value },
                      })
                    }
                    placeholder="Leave blank for automatic empathetic wording"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  await saveSettings({
                    network_monitor_mode: integrations.settings.network_monitor_mode || 'auto',
                    network_monitor_networks: integrations.settings.network_monitor_networks || '',
                    network_monitor_custom_message: integrations.settings.network_monitor_custom_message || '',
                  });
                  refreshNetworkMonitor(true);
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Monitor Rules &amp; Refresh
              </button>
            </div>

            <div className="space-y-4">
              <h3 className="font-bold text-base flex items-center gap-2 text-slate-900">
                <CreditCard className="w-5 h-5 text-blue-600" /> Automatic Payment Platforms (Paystack & Hubtel Ghana MoMo)
              </h3>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {integrations.gateways.map((gw: any, idx: number) => (
                  <div key={gw.provider} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-extrabold text-sm text-slate-900 flex flex-wrap items-center gap-2">
                          {gw.display_name}
                          {gw.envConfigured && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                              Render Env Vars Active ({gw.mode})
                            </span>
                          )}
                        </h4>
                        {gw.provider === 'paystack' && (
                          <p className="text-[11px] text-slate-400">
                            Webhook URL: <code>{window.location.origin}/api/payments/paystack/webhook</code> (Set <code>PAYSTACK_SECRET_KEY</code> &amp; <code>PAYSTACK_PUBLIC_KEY</code> in Render Env)
                          </p>
                        )}
                        {gw.provider === 'hubtel' && (
                          <p className="text-[11px] text-slate-400">
                            Checkout API: <code>https://payproxyapi.hubtel.com/items/initiate</code> • Callback/Webhook URL: <code>{window.location.origin}/api/payments/hubtel/webhook</code>
                          </p>
                        )}
                      </div>
                      <label className="flex items-center gap-2 font-bold">
                        <input
                          type="checkbox"
                          checked={gw.enabled}
                          onChange={(e) => {
                            const next = [...integrations.gateways];
                            next[idx] = { ...gw, enabled: e.target.checked };
                            setIntegrations({ ...integrations, gateways: next });
                          }}
                        />
                        Enabled
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {Object.entries(gw.config).map(([key, val]) => (
                        <div key={key}>
                          <label className="block font-semibold text-slate-500 mb-1 capitalize">{key}</label>
                          <input
                            type={key.toLowerCase().includes('secret') ? 'password' : 'text'}
                            value={String(val || '')}
                            onChange={(e) => {
                              const next = [...integrations.gateways];
                              next[idx] = {
                                ...gw,
                                config: { ...gw.config, [key]: e.target.value },
                              };
                              setIntegrations({ ...integrations, gateways: next });
                            }}
                            placeholder={`Enter ${key}`}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-[11px]"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button onClick={() => saveGateway(gw)} className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                        <Save className="w-3.5 h-3.5" /> Save
                      </button>
                      <button onClick={() => testGateway(gw.provider)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                        <Play className="w-3.5 h-3.5" /> Test Connection
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-2 text-slate-900">
                  <Plug className="w-5 h-5 text-purple-600" /> External Data Bundle Supplier APIs (Connect Other Sources)
                </h3>
                <button onClick={() => setShowNewSupplier((s) => !s)} className="px-3.5 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold cursor-pointer">
                  + Add New Supplier API
                </button>
              </div>

              {showNewSupplier && (
                <form onSubmit={createSupplier} className="bg-white rounded-2xl border border-purple-200 p-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <input required value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} placeholder="Provider Name (e.g. Techlink GH)" className="px-3 py-2 rounded-xl border border-slate-200" />
                  <input required value={newSupplier.baseUrl} onChange={(e) => setNewSupplier({ ...newSupplier, baseUrl: e.target.value })} placeholder="Base URL (https://api.example.com/api/v1)" className="px-3 py-2 rounded-xl border border-slate-200" />
                  <input value={newSupplier.endpointPath} onChange={(e) => setNewSupplier({ ...newSupplier, endpointPath: e.target.value })} placeholder="Order Endpoint (e.g. /orders)" className="px-3 py-2 rounded-xl border border-slate-200" />
                  <input value={newSupplier.testEndpointPath} onChange={(e) => setNewSupplier({ ...newSupplier, testEndpointPath: e.target.value })} placeholder="Test GET Path (e.g. /packages or /balance)" className="px-3 py-2 rounded-xl border border-slate-200" />
                  <select value={newSupplier.authType} onChange={(e) => setNewSupplier({ ...newSupplier, authType: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200">
                    <option value="bearer">Bearer Token (Authorization: Bearer)</option>
                    <option value="x-api-key">X-API-Key Header</option>
                    <option value="basic">Basic Auth</option>
                    <option value="custom">Custom Header</option>
                  </select>
                  <input value={newSupplier.apiKey} onChange={(e) => setNewSupplier({ ...newSupplier, apiKey: e.target.value })} placeholder="API Key / Token" className="px-3 py-2 rounded-xl border border-slate-200" />
                  <button type="submit" className="md:col-span-3 px-4 py-2.5 rounded-xl bg-purple-600 text-white font-bold cursor-pointer">Create Supplier Connector</button>
                </form>
              )}

              {integrations.suppliers.map((sup: any, idx: number) => (
                <div key={sup.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <input
                        value={sup.name}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, name: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        className="font-extrabold text-sm border-b border-transparent focus:border-blue-500 focus:outline-none"
                      />
                      {sup.last_test_status && (
                        <p className={`text-[11px] mt-0.5 ${sup.last_test_status.startsWith('Connected!') ? 'text-emerald-600 font-semibold' : 'text-amber-700'}`}>
                          Last test: {sup.last_test_status}
                        </p>
                      )}
                    </div>
                    <label className="flex items-center gap-2 font-bold">
                      <input
                        type="checkbox"
                        checked={sup.enabled}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, enabled: e.target.checked };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                      />
                      Active Supplier
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">Base URL</label>
                      <input
                        value={sup.base_url}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, base_url: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        placeholder="https://api.vendor.com/api/v1"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">Order Endpoint Path</label>
                      <input
                        value={sup.endpoint_path}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, endpoint_path: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        placeholder="/orders"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">Test Path (GET)</label>
                      <input
                        value={sup.test_endpoint_path || ''}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, test_endpoint_path: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        placeholder="/packages or /balance"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">Balance Path (GET) — pre-order check</label>
                      <input
                        value={sup.balance_endpoint_path || ''}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, balance_endpoint_path: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        placeholder="/wallet/balance (optional)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">Auth Type</label>
                      <select
                        value={sup.auth_type || 'bearer'}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, auth_type: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      >
                        <option value="bearer">Bearer Token (Authorization: Bearer)</option>
                        <option value="x-api-key">X-API-Key Header</option>
                        <option value="basic">Basic Auth</option>
                        <option value="custom">Custom Header</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">API Key / Token</label>
                      <input
                        type="password"
                        value={sup.api_key}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, api_key: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">HTTP Method</label>
                      <select
                        value={sup.http_method || 'POST'}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, http_method: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      >
                        <option value="POST">POST (JSON Body)</option>
                        <option value="GET">GET (Query URL)</option>
                      </select>
                    </div>
                  </div>

                  {sup.auth_type === 'custom' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-500 mb-1">Custom Header Name</label>
                        <input
                          value={sup.auth_header_name || ''}
                          onChange={(e) => {
                            const next = [...integrations.suppliers];
                            next[idx] = { ...sup, auth_header_name: e.target.value };
                            setIntegrations({ ...integrations, suppliers: next });
                          }}
                          placeholder="e.g. X-Secret-Key"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {sup.auth_type === 'basic' && (
                    <div>
                      <label className="block font-semibold text-slate-500 mb-1">API Secret (for Basic Auth)</label>
                      <input
                        type="password"
                        value={sup.api_secret || ''}
                        onChange={(e) => {
                          const next = [...integrations.suppliers];
                          next[idx] = { ...sup, api_secret: e.target.value };
                          setIntegrations({ ...integrations, suppliers: next });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-slate-500 mb-1">
                      JSON Payload Template (Placeholders: {'{{bundle_code}}'}, {'{{network_code}}'}, {'{{volume_gb}}'}, {'{{volume_mb}}'}, {'{{package_label}}'}, {'{{phone}}'}, {'{{reference}}'})
                    </label>
                    <textarea
                      rows={2}
                      value={sup.payload_template}
                      onChange={(e) => {
                        const next = [...integrations.suppliers];
                        next[idx] = { ...sup, payload_template: e.target.value };
                        setIntegrations({ ...integrations, suppliers: next });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => saveSupplier(sup)} className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                      <Save className="w-3.5 h-3.5" /> Save Supplier API
                    </button>
                    <button onClick={() => testSupplier(sup)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                      <Play className="w-3.5 h-3.5" /> Test GET Endpoint
                    </button>
                    <button
                      onClick={() => {
                        setOrderTestTarget(sup);
                        setOrderTestDryRun(String(sup.base_url || '').toLowerCase().includes('ordermartgh.com'));
                        setOrderTestResult(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-purple-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" /> Test Order Endpoint ({sup.http_method || 'POST'})
                    </button>
                    {integrations.suppliers.length > 1 && (
                      <button onClick={() => deleteSupplier(sup.id)} className="px-4 py-2 rounded-xl bg-red-50 text-red-600 border border-red-200 font-bold cursor-pointer">
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-base flex flex-wrap items-center gap-2 text-slate-900">
                    <Bell className="w-5 h-5 text-emerald-600" /> Customer Auto-Notifications (Email, SMS &amp; WhatsApp)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Automatically messages customers on registration (Welcome), payment confirmation (Congratulations), bundle delivery, MTN approval wait, or refund. Site In-App Bell is always active; paste an API key below for external Email, SMS, or WhatsApp.
                  </p>
                  <div className="flex flex-wrap gap-2 mt-2 text-[11px] font-bold">
                    <span className={`px-2.5 py-0.5 rounded-full ${integrations.messagingStatus?.emailConfigured ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                      Email: {integrations.messagingStatus?.emailConfigured ? `Connected (${integrations.messagingStatus.emailProvider})` : 'Needs Resend/Brevo API Key'}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full ${integrations.messagingStatus?.smsConfigured ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                      SMS: {integrations.messagingStatus?.smsConfigured ? `Connected (${integrations.messagingStatus.smsProvider})` : 'Needs Arkesel/mNotify Key'}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full ${integrations.messagingStatus?.whatsappConfigured ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                      WhatsApp: {integrations.messagingStatus?.whatsappConfigured ? `Connected (${integrations.messagingStatus.whatsappProvider})` : 'Needs Meta/UltraMsg/Webhook'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>Email Alerts</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={integrations.settings.notify_email_enabled !== 'false'}
                        onChange={(e) =>
                          setIntegrations({
                            ...integrations,
                            settings: { ...integrations.settings, notify_email_enabled: e.target.checked ? 'true' : 'false' },
                          })
                        }
                      />
                      Enabled
                    </label>
                  </div>
                  <select
                    value={integrations.settings.email_provider || 'disabled'}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, email_provider: e.target.value } })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="disabled">Disabled / Render Env Only</option>
                    <option value="resend">Resend (API Key)</option>
                    <option value="brevo">Brevo / Sendinblue (API Key)</option>
                    <option value="webhook">Custom Email Webhook</option>
                  </select>
                  <input
                    type="password"
                    value={integrations.settings.email_api_key || ''}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, email_api_key: e.target.value } })
                    }
                    placeholder="Resend / Brevo API Key (or set RESEND_API_KEY)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                  />
                  <input
                    value={integrations.settings.email_from || ''}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, email_from: e.target.value } })
                    }
                    placeholder="From: BOSS_BUNDLE <onboarding@resend.dev>"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                  />
                  {integrations.settings.email_provider === 'webhook' && (
                    <input
                      value={integrations.settings.email_webhook_url || ''}
                      onChange={(e) =>
                        setIntegrations({ ...integrations, settings: { ...integrations.settings, email_webhook_url: e.target.value } })
                      }
                      placeholder="https://your-email-webhook..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>Ghana SMS Alerts</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={integrations.settings.notify_sms_enabled !== 'false'}
                        onChange={(e) =>
                          setIntegrations({
                            ...integrations,
                            settings: { ...integrations.settings, notify_sms_enabled: e.target.checked ? 'true' : 'false' },
                          })
                        }
                      />
                      Enabled
                    </label>
                  </div>
                  <select
                    value={integrations.settings.sms_provider || 'disabled'}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, sms_provider: e.target.value } })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="disabled">Disabled / Render Env Only</option>
                    <option value="arkesel">Arkesel Ghana SMS</option>
                    <option value="mnotify">mNotify Ghana SMS</option>
                    <option value="webhook">Custom SMS Webhook</option>
                  </select>
                  <input
                    type="password"
                    value={integrations.settings.sms_api_key || ''}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, sms_api_key: e.target.value } })
                    }
                    placeholder="Arkesel / mNotify API Key"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                  />
                  <input
                    value={integrations.settings.sms_sender_id || 'BOSSBUNDLE'}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, sms_sender_id: e.target.value } })
                    }
                    placeholder="Sender ID (max 11 chars, e.g. BOSSBUNDLE)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                  />
                  {integrations.settings.sms_provider === 'webhook' && (
                    <input
                      value={integrations.settings.sms_webhook_url || ''}
                      onChange={(e) =>
                        setIntegrations({ ...integrations, settings: { ...integrations.settings, sms_webhook_url: e.target.value } })
                      }
                      placeholder="https://your-sms-webhook..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>WhatsApp Alerts</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={integrations.settings.notify_whatsapp_enabled !== 'false'}
                        onChange={(e) =>
                          setIntegrations({
                            ...integrations,
                            settings: { ...integrations.settings, notify_whatsapp_enabled: e.target.checked ? 'true' : 'false' },
                          })
                        }
                      />
                      Enabled
                    </label>
                  </div>
                  <select
                    value={integrations.settings.whatsapp_provider || 'disabled'}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, whatsapp_provider: e.target.value } })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="disabled">Disabled / Render Env Only</option>
                    <option value="meta_cloud">Meta WhatsApp Cloud API</option>
                    <option value="ultramsg">UltraMsg WhatsApp API</option>
                    <option value="webhook">Custom WhatsApp Webhook</option>
                  </select>
                  <input
                    type="password"
                    value={integrations.settings.whatsapp_api_key || ''}
                    onChange={(e) =>
                      setIntegrations({ ...integrations, settings: { ...integrations.settings, whatsapp_api_key: e.target.value } })
                    }
                    placeholder="WhatsApp API Token"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                  />
                  {integrations.settings.whatsapp_provider === 'meta_cloud' && (
                    <input
                      value={integrations.settings.whatsapp_phone_number_id || ''}
                      onChange={(e) =>
                        setIntegrations({ ...integrations, settings: { ...integrations.settings, whatsapp_phone_number_id: e.target.value } })
                      }
                      placeholder="Meta Phone Number ID"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  )}
                  {integrations.settings.whatsapp_provider === 'ultramsg' && (
                    <input
                      value={integrations.settings.whatsapp_instance_id || ''}
                      onChange={(e) =>
                        setIntegrations({ ...integrations, settings: { ...integrations.settings, whatsapp_instance_id: e.target.value } })
                      }
                      placeholder="UltraMsg Instance ID"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  )}
                  {integrations.settings.whatsapp_provider === 'webhook' && (
                    <input
                      value={integrations.settings.whatsapp_webhook_url || ''}
                      onChange={(e) =>
                        setIntegrations({ ...integrations, settings: { ...integrations.settings, whatsapp_webhook_url: e.target.value } })
                      }
                      placeholder="https://your-whatsapp-webhook..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                <button
                  onClick={() => saveSettings(integrations.settings)}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save Notification Settings
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={msgTestEvent}
                    onChange={(e) => setMsgTestEvent(e.target.value)}
                    className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="welcome">Welcome</option>
                    <option value="payment_confirmed">Congratulations (Paid)</option>
                    <option value="order_delivered">Delivered</option>
                  </select>
                  <input
                    value={msgTestEmail}
                    onChange={(e) => setMsgTestEmail(e.target.value)}
                    placeholder="Test email"
                    className="px-3 py-2 rounded-xl border border-slate-200 w-40"
                  />
                  <input
                    value={msgTestPhone}
                    onChange={(e) => setMsgTestPhone(e.target.value)}
                    placeholder="Test phone (059...)"
                    className="px-3 py-2 rounded-xl border border-slate-200 w-36"
                  />
                  <button
                    type="button"
                    disabled={msgTestSending}
                    onClick={async () => {
                      setMsgTestSending(true);
                      try {
                        // Auto-save any newly pasted keys before running the test
                        await api('/api/admin/settings', {
                          method: 'PUT',
                          body: JSON.stringify(integrations.settings),
                        });
                        const res = await api<any>('/api/admin/messaging/test', {
                          method: 'POST',
                          body: JSON.stringify({ email: msgTestEmail, phone: msgTestPhone, eventType: msgTestEvent }),
                        });
                        const hasFailure = ['email', 'sms', 'whatsapp'].some(
                          (k) => res.results?.[k] === 'failed'
                        );
                        notify(
                          `Saved & Tested -> Email: ${res.results?.email || 'skipped'}${res.results?.email === 'failed' && res.results?.emailDetail ? ` (${String(res.results.emailDetail).slice(0, 80)})` : ''}, SMS: ${res.results?.sms || 'skipped'}, WhatsApp: ${res.results?.whatsapp || 'skipped'}`,
                          hasFailure
                        );
                        loadAll();
                      } catch (err: any) {
                        notify(err.message, true);
                      } finally {
                        setMsgTestSending(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer disabled:opacity-60"
                  >
                    {msgTestSending ? 'Sending...' : 'Send Test Message'}
                  </button>
                </div>
              </div>

              {(integrations.messageLogs || []).length > 0 && (
                <div className="overflow-x-auto border rounded-xl border-slate-200">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-slate-50 text-slate-500 uppercase">
                      <tr><th className="px-3 py-2">Time</th><th className="px-3 py-2">Event</th><th className="px-3 py-2">Channel</th><th className="px-3 py-2">Recipient</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Details / Provider Response</th></tr>
                    </thead>
                    <tbody>
                      {integrations.messageLogs.slice(0, 15).map((m: any) => (
                        <tr key={m.id} className="border-t border-slate-100">
                          <td className="px-3 py-2 text-slate-400">{formatDateTime(m.created_at)}</td>
                          <td className="px-3 py-2 font-bold">{m.event_type}</td>
                          <td className="px-3 py-2 uppercase font-bold">{m.channel} ({m.provider})</td>
                          <td className="px-3 py-2 font-mono">{m.recipient_email || m.recipient_phone}</td>
                          <td className={`px-3 py-2 font-bold ${m.status === 'sent' ? 'text-emerald-600' : m.status === 'failed' ? 'text-red-600' : 'text-amber-600'}`}>{m.status}</td>
                          <td className="px-3 py-2 max-w-xs truncate" title={m.provider_response || m.message}>{m.provider_response || m.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-sm">Recent API Activity Logs</div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr><th className="px-4 py-2.5">Time</th><th className="px-4 py-2.5">Provider</th><th className="px-4 py-2.5">Endpoint</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Summary</th></tr>
                </thead>
                <tbody>
                  {integrations.logs.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No API calls logged yet.</td></tr>
                  ) : (
                    integrations.logs.map((l: any) => (
                      <tr key={l.id} className="border-t border-slate-100">
                        <td className="px-4 py-2.5 text-slate-500">{formatDateTime(l.created_at)}</td>
                        <td className="px-4 py-2.5 font-bold uppercase">{l.provider}</td>
                        <td className="px-4 py-2.5 font-mono">{l.endpoint}</td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full font-bold ${l.success ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                            {l.status_code}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">{l.summary}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {walletTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={adjustWallet} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-extrabold text-base">Adjust Wallet — {walletTarget.username}</h3>
            <p className="text-xs text-slate-500">Current Balance: <b>{formatGHS(walletTarget.wallet_balance)}</b></p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setWalletAction('credit')} className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${walletAction === 'credit' ? 'bg-emerald-600 text-white' : 'bg-slate-100'}`}>+ Credit</button>
              <button type="button" onClick={() => setWalletAction('debit')} className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${walletAction === 'debit' ? 'bg-red-600 text-white' : 'bg-slate-100'}`}>- Debit</button>
            </div>
            <input required type="number" step="0.01" min="0.01" value={walletAmount} onChange={(e) => setWalletAmount(e.target.value)} placeholder="Amount (GHS)" className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold" />
            <input value={walletNote} onChange={(e) => setWalletNote(e.target.value)} placeholder="Reason / Note" className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setWalletTarget(null)} className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer">Cancel</button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">Apply</button>
            </div>
          </form>
        </div>
      )}

      {orderTestTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={runOrderEndpointTest} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">
                Test Order Endpoint — {orderTestTarget.name}
              </h3>
              <button type="button" onClick={() => setOrderTestTarget(null)} className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer">
                ✕
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-2">
              <div>
                Live orders send <b>{orderTestTarget.http_method || 'POST'}</b> to{' '}
                <code className="font-mono font-bold">{orderTestTarget.base_url}</code> +{' '}
                <code className="font-mono font-bold">
                  {String(orderTestTarget.base_url || '').toLowerCase().includes('ordermartgh.com') && orderTestDryRun
                    ? '/orders/precheck'
                    : orderTestTarget.endpoint_path}
                </code>{' '}
                (duplicate prefixes stripped automatically).
              </div>
              {String(orderTestTarget.base_url || '').toLowerCase().includes('ordermartgh.com') && (
                <label className="flex items-center gap-2 font-bold text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={orderTestDryRun}
                    onChange={(e) => setOrderTestDryRun(e.target.checked)}
                  />
                  Use Safe Precheck (/orders/precheck — validates route, key &amp; bundle with GHS 0.00 charged)
                </label>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Network</label>
                <select value={orderTestNetwork} onChange={(e) => setOrderTestNetwork(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-200">
                  <option value="MTN">MTN</option>
                  <option value="TELECEL">TELECEL</option>
                  <option value="AT - iShare">AT - iShare</option>
                  <option value="AT - BigTime">AT - BigTime</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Volume (GB)</label>
                <input type="number" min="1" required value={orderTestVolume} onChange={(e) => setOrderTestVolume(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-200" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Phone</label>
                <input type="tel" required value={orderTestPhone} onChange={(e) => setOrderTestPhone(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-200" />
              </div>
            </div>

            {orderTestResult && (
              <div className={`p-3.5 rounded-xl border space-y-2 ${orderTestResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'}`}>
                <div className="font-bold">
                  HTTP {orderTestResult.status} — {orderTestResult.message}
                </div>
                {orderTestResult.url && (
                  <div className="text-[11px] font-mono break-all">
                    <b>Final URL:</b> {orderTestResult.method || 'POST'} {orderTestResult.url}
                  </div>
                )}
                {orderTestResult.sentBody && (
                  <div>
                    <div className="font-semibold opacity-75">Sent JSON Body:</div>
                    <pre className="p-2 rounded-lg bg-white/80 font-mono text-[11px] overflow-x-auto">{orderTestResult.sentBody}</pre>
                  </div>
                )}
                <div>
                  <div className="font-semibold opacity-75">Vendor Response:</div>
                  <pre className="p-2 rounded-lg bg-white/80 font-mono text-[11px] overflow-x-auto max-h-40">{orderTestResult.responseBody || '(empty response)'}</pre>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setOrderTestTarget(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 font-bold cursor-pointer">
                Close
              </button>
              <button type="submit" disabled={orderTestLoading} className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold cursor-pointer disabled:opacity-60">
                {orderTestLoading ? 'Sending Order Test...' : `Send ${orderTestTarget.http_method || 'POST'} Test`}
              </button>
            </div>
          </form>
        </div>
      )}

      <NetworkStatusPopup
        open={previewNetPopupOpen}
        status={
          networkStatus?.hasAlert
            ? networkStatus
            : {
                hasAlert: true,
                overallStatus: 'maintenance',
                severity: 'warning',
                supplierName: networkStatus?.supplierName || 'OrderMart GH',
                affectedNetworks: ['MTN'],
                networks: {
                  MTN: { status: 'maintenance', label: 'Maintenance / Paused' },
                  TELECEL: { status: 'operational', label: 'Normal Speed' },
                  'AT - iShare': { status: 'operational', label: 'Normal Speed' },
                  'AT - BigTime': { status: 'operational', label: 'Normal Speed' },
                },
                headline: 'MTN Maintenance Notice — Thank You for Your Patience',
                message:
                  "Dear valued customer, MTN is currently undergoing temporary telecom maintenance on our supplier's end (other networks remain available as normal). We really appreciate your patience while the telecom engineers wrap this up.",
                reassurancePoints: [
                  'Your payments and wallet balance are 100% safe — every transaction is tracked automatically.',
                  'If an MTN number awaits approval or a vendor delays an order, our system retries automatically or refunds you cleanly.',
                  'Need an urgent update? Use Track Order anytime or message our WhatsApp support team directly.',
                ],
                incidentKey: 'preview',
                checkedAt: new Date().toISOString(),
              }
        }
        whatsappUrl={integrations?.settings?.community_whatsapp_url || 'https://wa.me/233536072060'}
        supportPhone={integrations?.settings?.whatsapp_channel_phone || '0536072060'}
        onAcknowledge={() => setPreviewNetPopupOpen(false)}
      />
    </div>
  );
};
