import React, { useEffect, useState } from 'react';
import {
  Home,
  Wifi,
  ShoppingBag,
  Star,
  Wallet,
  User as UserIcon,
  AlertTriangle,
  Users,
  Rocket,
  Store,
  UserPlus,
  Banknote,
  LogOut,
  MessageCircle,
  Bell,
  Moon,
  Sun,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Shield,
  Menu,
  Search,
} from 'lucide-react';
import { api, getToken, setToken } from './lib/api';
import { DataPackage, NetworkMonitorStatus, PublicConfig, ThemeMode, User } from './types';
import { getSavedTheme, getThemeClasses, saveTheme } from './lib/theme';
import { WelcomePage } from './pages/WelcomePage';
import { AuthPage } from './pages/AuthPage';
import {
  AfaOrdersView,
  ComplaintsView,
  DashboardView,
  OrdersView,
  ProfileView,
  ReferralsView,
  RoleUpgradeView,
  TransactionsView,
} from './pages/UserPages';
import { MyStoreView, SubAgentsView, WithdrawRewardsView } from './pages/AgentPages';
import { StorefrontPage } from './pages/StorefrontPage';
import { AdminPortal } from './pages/AdminPortal';
import { PackageGrid } from './components/PackageGrid';
import { TopTickerBar } from './components/TopTickerBar';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { OrderTrackerModal, OrderTrackerPanel } from './components/OrderTracker';
import { NetworkStatusBanner, NetworkStatusPopup } from './components/NetworkStatusPopup';
import {
  AddFundsModal,
  BuyBundleModal,
  CartItem,
  CartModal,
  SandboxPaymentModal,
  SendClaimModal,
} from './components/Modals';

type SectionId =
  | 'dashboard'
  | 'packages'
  | 'orders'
  | 'track'
  | 'afa'
  | 'transactions'
  | 'profile'
  | 'complaints'
  | 'referrals'
  | 'upgrade'
  | 'store'
  | 'subagents'
  | 'withdraw';

export function App() {
  const [routePath, setRoutePath] = useState(() => window.location.pathname);
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [authInitialType, setAuthInitialType] = useState<'user' | 'agent'>('user');
  const [section, setSection] = useState<SectionId>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setThemeState] = useState<ThemeMode>(() => getSavedTheme());
  const [trackerOpen, setTrackerOpen] = useState(false);

  function setTheme(next: ThemeMode) {
    setThemeState(next);
    saveTheme(next);
  }

  const tc = getThemeClasses(theme);
  const darkMode = tc.isDark;

  const [config, setConfig] = useState<PublicConfig>({
    siteName: 'BOSS_BUNDLE',
    afaPrice: 15,
    maturityGoal: 100,
    communityWhatsappUrl: 'https://wa.me/233536072060',
    whatsappChannelUrl: 'https://wa.me/233536072060',
    whatsappChannelPhone: '0536072060',
    supportPhone: '0536072060',
    paymentGateways: [],
  });
  const [packages, setPackages] = useState<DataPackage[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);

  // Modals
  const [buyPkg, setBuyPkg] = useState<DataPackage | null>(null);
  const [addFundsOpen, setAddFundsOpen] = useState(false);
  const [sendClaimOpen, setSendClaimOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [complaintOrderCode, setComplaintOrderCode] = useState('');
  const [sandbox, setSandbox] = useState<{ open: boolean; ref: string; amount: number; provider: string }>({
    open: false,
    ref: '',
    amount: 0,
    provider: 'paystack',
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const [userNotifications, setUserNotifications] = useState<any[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [networkStatus, setNetworkStatus] = useState<NetworkMonitorStatus | null>(null);
  const [networkPopupOpen, setNetworkPopupOpen] = useState(false);
  const [forceNetworkPopupOnLogin, setForceNetworkPopupOnLogin] = useState(false);

  function navigate(path: string) {
    window.history.pushState({}, '', path);
    setRoutePath(path);
  }

  function notify(msg: string, error = false) {
    setToast({ msg, error });
    setTimeout(() => setToast(null), 4500);
  }

  async function refreshUserAndData() {
    const cfg = await api<PublicConfig>('/api/public/config').catch(() => null);
    if (cfg) setConfig(cfg);

    if (getToken()) {
      try {
        const me = await api<{ user: User }>('/api/auth/me');
        setUser(me.user);
        const nf = await api<{ messages: any[]; unreadCount: number }>('/api/notifications').catch(() => ({ messages: [], unreadCount: 0 }));
        setUserNotifications(nf.messages || []);
        setUnreadNotifCount(Number(nf.unreadCount || 0));
      } catch {
        setToken(null);
        setUser(null);
      }
    }
    const pkgRes = await api<{ packages: DataPackage[] }>('/api/packages').catch(() => ({ packages: [] }));
    setPackages(pkgRes.packages || []);
    const netRes = await api<NetworkMonitorStatus>('/api/network-status').catch(() => null);
    if (netRes) setNetworkStatus(netRes);
    setRefreshTrigger((t) => t + 1);
    setAuthChecked(true);
  }

  useEffect(() => {
    if (!user || user.role === 'super_admin' || !networkStatus?.hasAlert) return;
    const ackKey = `boss_bundle_net_ack_${user.id}_${networkStatus.incidentKey}`;
    let alreadyAcked = false;
    try {
      alreadyAcked = sessionStorage.getItem(ackKey) === '1';
    } catch {
      alreadyAcked = false;
    }
    if (forceNetworkPopupOnLogin || !alreadyAcked) {
      setNetworkPopupOpen(true);
      if (forceNetworkPopupOnLogin) setForceNetworkPopupOnLogin(false);
    }
  }, [user?.id, networkStatus?.hasAlert, networkStatus?.incidentKey, forceNetworkPopupOnLogin]);

  function acknowledgeNetworkPopup() {
    if (user && networkStatus?.incidentKey) {
      try {
        sessionStorage.setItem(`boss_bundle_net_ack_${user.id}_${networkStatus.incidentKey}`, '1');
      } catch {
        // ignore storage errors
      }
    }
    setNetworkPopupOpen(false);
  }

  useEffect(() => {
    const onPop = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', onPop);

    // Handle Paystack/Hubtel/Flutterwave redirect callback ?payment_ref=...
    const params = new URLSearchParams(window.location.search);
    const paymentRef = params.get('payment_ref') || params.get('reference') || params.get('trxref') || params.get('clientReference');
    if (paymentRef) {
      api<any>(`/api/payments/status/${encodeURIComponent(paymentRef)}`)
        .then(async (st) => {
          if (st.status === 'completed' && (st.webhookVerified || st.serverVerified)) {
            notify(`Payment confirmed via ${String(st.provider || 'gateway').toUpperCase()} and order processed!`);
          } else if (st.status === 'failed') {
            notify(st.failureReason || 'Payment failed or was declined.', true);
          } else if (st.provider === 'hubtel' || st.provider === 'flutterwave') {
            const vr = await api<any>('/api/payments/verify', {
              method: 'POST',
              body: JSON.stringify({ reference: paymentRef }),
            }).catch((e) => ({ error: e.message }));
            if (vr?.verified) {
              notify(`Payment verified via ${String(st.provider).toUpperCase()} and order processed!`);
            } else {
              notify(vr?.error || `Payment ${paymentRef} is still awaiting confirmation...`);
            }
          } else {
            notify(`Payment ${paymentRef} is awaiting webhook confirmation...`);
          }
          window.history.replaceState({}, '', window.location.pathname);
          refreshUserAndData();
        })
        .catch(() => {});
    }

    refreshUserAndData();
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Route: /admin OR logged in as super_admin -> Dedicated Super Admin Management & Monetization Portal
  // (Super Admins never land on the buyer data-buying dashboard)
  if (routePath === '/admin' || routePath === '/super-admin' || user?.role === 'super_admin') {
    return (
      <AdminPortal
        currentUser={user}
        onAuthenticated={(u) => {
          setUser(u);
          setForceNetworkPopupOnLogin(true);
          refreshUserAndData();
        }}
        onExitAdmin={() => {
          if (user?.role === 'super_admin') {
            setToken(null);
            setUser(null);
          }
          navigate('/');
        }}
        onOpenStorefront={(slug) => navigate(`/store/${slug}`)}
      />
    );
  }

  // Route: /store/:slug or /buy/:code -> Public Agent Storefront
  if (routePath.startsWith('/store/') || routePath.startsWith('/buy/')) {
    const identifier = routePath.replace(/^\/(store|buy)\//, '').split('/')[0];
    return (
      <StorefrontPage
        identifier={identifier}
        currentUser={user}
        theme={theme}
        onChangeTheme={setTheme}
        tickerText={config.tickerText}
        whatsappUrl={config.whatsappChannelUrl || config.communityWhatsappUrl}
        onExit={() => navigate('/')}
      />
    );
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center text-sm font-semibold text-slate-500">
        Loading BOSS_BUNDLE...
      </div>
    );
  }

  if (!user) {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref') || '';
    const isAgentPath =
      routePath === '/agent' ||
      routePath === '/register-agent' ||
      params.get('role') === 'agent' ||
      ref.trim().toUpperCase().startsWith('BB-AG-');
    const isDirectAuthPath = routePath === '/login' || routePath === '/register' || isAgentPath || Boolean(ref);
    const whatsappUrl = config.whatsappChannelUrl || config.communityWhatsappUrl || 'https://wa.me/233536072060';
    const whatsappPhone = config.whatsappChannelPhone || config.supportPhone || '0536072060';

    if (!showAuthScreen && !isDirectAuthPath) {
      return (
        <WelcomePage
          whatsappUrl={whatsappUrl}
          whatsappPhone={whatsappPhone}
          tickerText={config.tickerText}
          theme={theme}
          onChangeTheme={setTheme}
          onJoinNow={(mode = 'register', type = 'user') => {
            setAuthInitialMode(mode);
            setAuthInitialType(type);
            setShowAuthScreen(true);
          }}
          onGoAdmin={() => navigate('/admin')}
        />
      );
    }

    return (
      <AuthPage
        initialMode={ref || isAgentPath ? 'register' : showAuthScreen ? authInitialMode : routePath === '/register' ? 'register' : 'login'}
        initialAccountType={isAgentPath ? 'agent' : showAuthScreen ? authInitialType : 'user'}
        referralCode={ref}
        whatsappUrl={whatsappUrl}
        whatsappPhone={whatsappPhone}
        tickerText={config.tickerText}
        theme={theme}
        onChangeTheme={setTheme}
        onBackToWelcome={!isDirectAuthPath ? () => setShowAuthScreen(false) : undefined}
        onAuthenticated={(u) => {
          setUser(u);
          setForceNetworkPopupOnLogin(true);
          refreshUserAndData();
        }}
        onGoAdmin={() => navigate('/admin')}
      />
    );
  }

  const isAgent = user.role === 'agent';

  const menuItems: {
    id: SectionId;
    label: string;
    icon: any;
    iconBg: string;
    agentOnly?: boolean;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: Home, iconBg: 'text-blue-600' },
    { id: 'packages', label: 'Data Packages', icon: Wifi, iconBg: 'text-emerald-600' },
    { id: 'orders', label: 'My Orders', icon: ShoppingBag, iconBg: 'text-blue-500' },
    { id: 'track', label: 'Track Orders', icon: Search, iconBg: 'text-cyan-500' },
    { id: 'afa', label: 'AFA Orders', icon: Star, iconBg: 'text-amber-500' },
    { id: 'transactions', label: 'Transactions', icon: Wallet, iconBg: 'text-orange-500' },
    { id: 'profile', label: 'Profile', icon: UserIcon, iconBg: 'text-purple-600' },
    { id: 'complaints', label: 'My Complaints', icon: AlertTriangle, iconBg: 'text-pink-600' },
    { id: 'referrals', label: 'Referrals', icon: Users, iconBg: 'text-rose-500' },
    { id: 'upgrade', label: 'Role Upgrade', icon: Rocket, iconBg: 'text-indigo-600' },
    { id: 'store', label: 'My Store', icon: Store, iconBg: 'text-emerald-600', agentOnly: true },
    { id: 'subagents', label: 'Sub-agents', icon: UserPlus, iconBg: 'text-pink-600', agentOnly: true },
    { id: 'withdraw', label: 'Withdraw Rewards', icon: Banknote, iconBg: 'text-teal-600', agentOnly: true },
  ];

  const visibleMenu = menuItems.filter((item) => !item.agentOnly || isAgent);
  const currentTitle = visibleMenu.find((m) => m.id === section)?.label || 'Dashboard';

  function handleAddToCart(pkg: DataPackage) {
    setCart((prev) => [...prev, { id: `${pkg.id}-${Date.now()}`, pkg, phone: '' }]);
    notify(`Added ${pkg.network} ${pkg.label} to cart.`);
  }

  return (
    <div className={`min-h-screen flex ${tc.pageBg} transition-colors duration-200`}>
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div onClick={() => setMobileMenuOpen(false)} className="fixed inset-0 bg-slate-900/50 z-30 lg:hidden" />
      )}

      {/* Left Sidebar matching video */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen border-r transition-all duration-200 flex flex-col ${tc.sidebarBg} ${
          sidebarCollapsed ? 'w-20' : 'w-60'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="px-4 py-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563eb] to-[#6366f1] text-white font-black text-sm flex items-center justify-center shrink-0 shadow-sm">
              BB
            </div>
            {!sidebarCollapsed && (
              <span className="font-black text-sm tracking-tight truncate">BOSS_BUNDLE</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:flex w-6 h-6 rounded-full border border-slate-200 items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            {sidebarCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* User summary pill */}
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-xs shrink-0">
            {user.first_name[0]}
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">
                {user.role === 'user' ? 'Non-Agent' : 'Agent'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {visibleMenu.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  active ? tc.navActive : tc.navIdle
                }`}
              >
                <item.icon className={`w-4 h-4 shrink-0 ${active ? 'text-current' : item.iconBg}`} />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Bottom Actions matching video */}
        <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <a
            href={config.whatsappChannelUrl || config.communityWhatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="w-full py-2.5 px-3 rounded-xl bg-[#00a859] hover:bg-[#00944e] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Updates ({config.whatsappChannelPhone || config.supportPhone || '0536072060'})</span>}
          </a>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setUser(null);
            }}
            className="w-full py-2 px-3 rounded-xl text-red-500 hover:bg-red-50 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <TopTickerBar
          text={config.tickerText}
          onOpenUpdatesUrl={config.whatsappChannelUrl || config.communityWhatsappUrl}
        />

        {/* Top Bar matching video */}
        <header
          className={`sticky top-0 z-20 border-b px-4 lg:px-7 py-3 flex flex-wrap items-center justify-between gap-2 ${tc.headerBg} backdrop-blur-xs`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`lg:hidden p-2 rounded-lg border ${tc.inputBg}`}
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight">{currentTitle}</h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setTrackerOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Track Order</span>
            </button>

            <ThemeSwitcher theme={theme} onChange={setTheme} compact />

            <button
              type="button"
              onClick={async () => {
                setNotifOpen(true);
                try {
                  const nf = await api<{ messages: any[]; unreadCount: number }>('/api/notifications');
                  setUserNotifications(nf.messages || []);
                  setUnreadNotifCount(Number(nf.unreadCount || 0));
                } catch {}
              }}
              title="Messages & Order Alerts"
              className="relative p-2 rounded-xl hover:bg-white/10 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="relative p-2 rounded-xl hover:bg-white/10 cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4" />
              <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center">
                {cart.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSection('profile')}
              className={`flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${tc.inputBg}`}
            >
              <div className="w-6 h-6 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center">
                {user.first_name[0]}
              </div>
              <span className="hidden sm:inline">
                {user.role === 'user' ? 'User' : 'Agent'}
              </span>
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 lg:p-7 max-w-[1400px] w-full mx-auto space-y-5">
          {networkStatus?.hasAlert && (
            <NetworkStatusBanner status={networkStatus} onOpenPopup={() => setNetworkPopupOpen(true)} />
          )}

          {toast && (
            <div
              className={`p-3.5 rounded-xl text-xs font-bold border shadow-sm ${
                toast.error
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              {toast.msg}
            </div>
          )}

          {section === 'dashboard' && (
            <DashboardView
              user={user}
              config={config}
              packages={packages}
              darkMode={darkMode}
              onBuyNow={(p) => setBuyPkg(p)}
              onAddToCart={handleAddToCart}
              onOpenAddFunds={() => setAddFundsOpen(true)}
              onOpenSendClaim={() => setSendClaimOpen(true)}
              onNotify={notify}
              refreshTrigger={refreshTrigger}
            />
          )}

          {section === 'packages' && (
            <PackageGrid
              packages={packages}
              darkMode={darkMode}
              theme={theme}
              onBuyNow={(p) => setBuyPkg(p)}
              onAddToCart={handleAddToCart}
            />
          )}

          {section === 'orders' && (
            <OrdersView
              darkMode={darkMode}
              refreshTrigger={refreshTrigger}
              onFileComplaint={(code) => {
                setComplaintOrderCode(code);
                setSection('complaints');
              }}
            />
          )}

          {section === 'track' && (
            <OrderTrackerPanel theme={theme} isAuthenticated />
          )}

          {section === 'afa' && (
            <AfaOrdersView
              config={config}
              darkMode={darkMode}
              onNotify={notify}
              refreshTrigger={refreshTrigger}
              onLaunchSandbox={(ref, amount, provider) => setSandbox({ open: true, ref, amount, provider })}
            />
          )}

          {section === 'transactions' && (
            <TransactionsView darkMode={darkMode} refreshTrigger={refreshTrigger} />
          )}

          {section === 'profile' && (
            <ProfileView
              user={user}
              darkMode={darkMode}
              onUserUpdated={refreshUserAndData}
              onNotify={notify}
            />
          )}

          {section === 'complaints' && (
            <ComplaintsView
              darkMode={darkMode}
              prefillOrderCode={complaintOrderCode}
              onNotify={notify}
            />
          )}

          {section === 'referrals' && <ReferralsView darkMode={darkMode} onNotify={notify} />}

          {section === 'upgrade' && (
            <RoleUpgradeView
              user={user}
              darkMode={darkMode}
              onUserUpdated={refreshUserAndData}
              onNotify={notify}
            />
          )}

          {section === 'store' && isAgent && (
            <MyStoreView
              darkMode={darkMode}
              onOpenStorefront={(slug) => navigate(`/store/${slug}`)}
              onGoSubAgents={() => setSection('subagents')}
              onNotify={notify}
            />
          )}

          {section === 'subagents' && isAgent && (
            <SubAgentsView darkMode={darkMode} onNotify={notify} />
          )}

          {section === 'withdraw' && isAgent && (
            <WithdrawRewardsView darkMode={darkMode} onNotify={notify} />
          )}
        </main>
      </div>

      {/* Floating Support & Scroll-to-Top Buttons matching video */}
      <div className="fixed bottom-5 right-5 flex flex-col gap-2.5 z-30">
        <button
          type="button"
          onClick={() => setSection('complaints')}
          title="Support & Complaints"
          className="w-11 h-11 rounded-full bg-[#6f2cf3] hover:bg-purple-700 text-white shadow-lg flex items-center justify-center cursor-pointer"
        >
          <MessageCircle className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          title="Back to top"
          className="w-11 h-11 rounded-full bg-[#2563eb] hover:bg-blue-700 text-white shadow-lg flex items-center justify-center cursor-pointer"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
      </div>

      {/* Modals */}
      <BuyBundleModal
        pkg={buyPkg}
        user={user}
        gateways={config.paymentGateways}
        onClose={() => setBuyPkg(null)}
        onSuccess={(msg) => {
          notify(msg);
          refreshUserAndData();
        }}
        onLaunchSandbox={(ref, amount, provider) => setSandbox({ open: true, ref, amount, provider })}
      />

      <AddFundsModal
        open={addFundsOpen}
        gateways={config.paymentGateways}
        onClose={() => setAddFundsOpen(false)}
        onSuccess={(msg) => {
          notify(msg);
          refreshUserAndData();
        }}
        onLaunchSandbox={(ref, amount, provider) => setSandbox({ open: true, ref, amount, provider })}
      />

      <SendClaimModal
        open={sendClaimOpen}
        walletBalance={user.wallet_balance}
        onClose={() => setSendClaimOpen(false)}
        onSuccess={(msg) => {
          notify(msg);
          refreshUserAndData();
        }}
      />

      <CartModal
        open={cartOpen}
        items={cart}
        walletBalance={user.wallet_balance}
        onUpdatePhone={(id, phone) =>
          setCart((prev) => prev.map((item) => (item.id === id ? { ...item, phone } : item)))
        }
        onRemove={(id) => setCart((prev) => prev.filter((item) => item.id !== id))}
        onClear={() => setCart([])}
        onClose={() => setCartOpen(false)}
        onSuccess={(msg) => {
          notify(msg);
          refreshUserAndData();
        }}
      />

      <SandboxPaymentModal
        open={sandbox.open}
        reference={sandbox.ref}
        amount={sandbox.amount}
        provider={sandbox.provider}
        onClose={() => setSandbox((s) => ({ ...s, open: false }))}
        onVerified={() => {
          setSandbox((s) => ({ ...s, open: false }));
          notify('Payment verified and processed!');
          refreshUserAndData();
        }}
      />

      <OrderTrackerModal
        open={trackerOpen}
        theme={theme}
        isAuthenticated
        onClose={() => setTrackerOpen(false)}
      />

      <NetworkStatusPopup
        open={networkPopupOpen}
        status={networkStatus}
        theme={theme}
        whatsappUrl={config.whatsappChannelUrl || config.communityWhatsappUrl}
        supportPhone={config.whatsappChannelPhone || config.supportPhone || '0536072060'}
        onAcknowledge={acknowledgeNetworkPopup}
        onOpenTrackOrder={() => setSection('track')}
      />

      {notifOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`rounded-2xl max-w-lg w-full max-h-[80vh] overflow-y-auto shadow-2xl border p-5 space-y-4 ${tc.surfaceBg}`}>
            <div className="flex items-center justify-between border-b pb-3 border-slate-200/20">
              <div className="flex items-center gap-2 font-black text-base">
                <Bell className="w-4 h-4 text-blue-500" />
                <span>Messages &amp; Alerts ({userNotifications.length})</span>
              </div>
              <div className="flex items-center gap-2">
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api('/api/notifications/read', { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
                      setUnreadNotifCount(0);
                      setUserNotifications((prev) => prev.map((m) => ({ ...m, is_read: 1 })));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${tc.inputBg}`}
                >
                  Close
                </button>
              </div>
            </div>

            {userNotifications.length === 0 ? (
              <p className={`text-xs text-center py-8 ${tc.mutedText}`}>
                No notifications yet. Welcome messages, payment confirmations, and delivery updates will appear here as well as via Email, SMS, or WhatsApp.
              </p>
            ) : (
              <div className="space-y-2.5">
                {userNotifications.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-xl border text-xs space-y-1 ${tc.subSurfaceBg} ${
                      !m.is_read ? 'border-blue-500/60' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold">{m.subject || m.event_type}</span>
                      <span className={`text-[10px] ${tc.mutedText}`}>
                        {new Date(m.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="leading-relaxed opacity-90">{m.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
