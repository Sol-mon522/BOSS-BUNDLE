import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Store,
  Lock,
  Copy,
  ExternalLink,
  Edit3,
  Package,
  DollarSign,
  Users,
  Wallet,
  CheckCircle2,
  Pencil,
  Trash2,
  Plus,
  ArrowLeft,
  Search,
  Megaphone,
  X,
} from 'lucide-react';
import { api, formatDateTime, formatGHS } from '../lib/api';

function NetworkMiniBadge({ network }: { network: string }) {
  const isMtn = network === 'MTN';
  const isTel = network === 'TELECEL';
  return (
    <div className="inline-flex items-center gap-2">
      <span
        className={`w-6 h-6 rounded-full text-[9px] font-black flex items-center justify-center shrink-0 ${
          isMtn
            ? 'bg-yellow-400 text-slate-900'
            : isTel
            ? 'bg-red-600 text-white'
            : 'bg-sky-500 text-white'
        }`}
      >
        {isMtn ? 'MTN' : isTel ? 'T' : 'at'}
      </span>
      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px] whitespace-nowrap">
        {network}
      </span>
    </div>
  );
}

export const MyStoreView: React.FC<{
  darkMode: boolean;
  onOpenStorefront: (slug: string) => void;
  onGoSubAgents?: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}> = ({ darkMode, onOpenStorefront, onGoSubAgents, onNotify }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'overview' | 'edit' | 'packages'>('overview');

  // Create / Edit store fields matching video
  const [storeName, setStoreName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('Fast Delivery');
  const [customDomain, setCustomDomain] = useState('');
  const [accentColor, setAccentColor] = useState('#4f46e5');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [whatsappCommunityLink, setWhatsappCommunityLink] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [savingStore, setSavingStore] = useState(false);

  // Announcement state
  const [editingAnnouncement, setEditingAnnouncement] = useState(false);
  const [announcementText, setAnnouncementText] = useState('');

  // Manage Packages state matching video
  const [pkgSearch, setPkgSearch] = useState('');
  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [pkgPage, setPkgPage] = useState(1);
  const [editPkgModal, setEditPkgModal] = useState<any>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editSubAgentPrice, setEditSubAgentPrice] = useState('');
  const [editActive, setEditActive] = useState(true);

  const [addPkgOpen, setAddPkgOpen] = useState(false);
  const [addPkgId, setAddPkgId] = useState<number | ''>('');
  const [addPkgPrice, setAddPkgPrice] = useState('');

  const earningsRef = useRef<HTMLDivElement>(null);

  async function loadStore() {
    setLoading(true);
    try {
      const res = await api<any>('/api/agent/store');
      setData(res);
      if (res.store) {
        setStoreName(res.store.store_name);
        setSlug(res.store.slug);
        setDescription(res.store.tagline || 'Fast Delivery');
        setCustomDomain(res.store.custom_domain || '');
        setAccentColor(res.store.accent_color || '#4f46e5');
        setSupportWhatsapp(res.store.support_whatsapp || '');
        setWhatsappCommunityLink(res.store.whatsapp_community_link || '');
        setLogoUrl(res.store.logo_url || '');
        setAnnouncementText(res.store.announcement || '');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStore().catch(() => {});
  }, []);

  async function handleSaveStore(e: React.FormEvent, isNew = false) {
    e.preventDefault();
    setSavingStore(true);
    try {
      await api('/api/agent/store', {
        method: 'POST',
        body: JSON.stringify({
          storeName,
          slug: slug || storeName,
          description,
          customDomain,
          accentColor,
          supportWhatsapp,
          whatsappCommunityLink,
          logoUrl,
        }),
      });
      await loadStore();
      if (isNew) {
        onNotify('Store created automatically with pre-fixed prices! You can customize your prices below.');
        setView('packages');
      } else {
        onNotify('Store updated successfully!');
        setView('overview');
      }
    } catch (err: any) {
      onNotify(err.message, true);
    } finally {
      setSavingStore(false);
    }
  }

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      onNotify('Logo image must be under 1MB.', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function handleSaveAnnouncement() {
    try {
      await api('/api/agent/store/announcement', {
        method: 'PUT',
        body: JSON.stringify({ announcement: announcementText }),
      });
      setEditingAnnouncement(false);
      onNotify('Shop announcement saved!');
      loadStore();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  async function handleSaveSinglePackage(e: React.FormEvent) {
    e.preventDefault();
    if (!editPkgModal) return;
    try {
      await api(`/api/agent/store/packages/${editPkgModal.package_id}`, {
        method: 'PUT',
        body: JSON.stringify({
          salePrice: Number(editPrice),
          subAgentPrice: editSubAgentPrice ? Number(editSubAgentPrice) : null,
          active: editActive,
        }),
      });
      setEditPkgModal(null);
      onNotify('Package price updated!');
      loadStore();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  async function handleToggleStatus(p: any) {
    try {
      await api(`/api/agent/store/packages/${p.package_id}`, {
        method: 'PUT',
        body: JSON.stringify({
          salePrice: p.sale_price,
          subAgentPrice: p.sub_agent_price,
          active: !p.active,
        }),
      });
      loadStore();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  async function handleDeletePackage(p: any) {
    try {
      await api(`/api/agent/store/packages/${p.package_id}`, { method: 'DELETE' });
      onNotify(`Removed ${p.network} ${p.label} from your store.`);
      loadStore();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  async function handleAddPackage(e: React.FormEvent) {
    e.preventDefault();
    if (!addPkgId) return;
    try {
      await api('/api/agent/store/packages', {
        method: 'POST',
        body: JSON.stringify({
          packageId: Number(addPkgId),
          salePrice: Number(addPkgPrice),
          active: true,
        }),
      });
      setAddPkgOpen(false);
      setAddPkgId('');
      setAddPkgPrice('');
      onNotify('Package added to your store!');
      loadStore();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  function copy(text: string) {
    navigator.clipboard.writeText(text);
    onNotify('Copied to clipboard!');
  }

  const filteredPackages = useMemo(() => {
    const list: any[] = data?.packages || [];
    if (!pkgSearch.trim()) return list;
    const q = pkgSearch.toLowerCase();
    return list.filter(
      (p) =>
        p.network.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        String(p.volume_gb * 1000).includes(q) ||
        String(p.sale_price).includes(q)
    );
  }, [data?.packages, pkgSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredPackages.length / entriesPerPage));
  const pagedPackages = filteredPackages.slice((pkgPage - 1) * entriesPerPage, pkgPage * entriesPerPage);

  const missingCatalog = useMemo(() => {
    const existingIds = new Set((data?.packages || []).map((p: any) => p.package_id));
    return (data?.catalogPackages || []).filter((c: any) => !existingIds.has(c.id));
  }, [data?.packages, data?.catalogPackages]);

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-500">Loading store...</div>;
  }

  if (!data?.storeAccess) {
    return (
      <div className={`rounded-2xl border p-10 text-center shadow-xs space-y-4 ${cardBg}`}>
        <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-extrabold">Store Access Pending Super Admin Approval</h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          Your Agent account is active, and Super Admin controls when Store Creation is unlocked. Once Super Admin grants Store Access, your store and default prices will be created automatically.
        </p>
        <button
          type="button"
          onClick={async () => {
            try {
              const res = await api<any>('/api/agent/request-store-access', { method: 'POST', body: JSON.stringify({}) });
              onNotify(res.message);
            } catch (err: any) {
              onNotify(err.message, true);
            }
          }}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7c3aed] text-white font-bold text-xs shadow-sm cursor-pointer"
        >
          Request Store Access from Super Admin
        </button>
      </div>
    );
  }

  // First-time store creation screen -> automatically creates active store + pre-fixed prices!
  if (!data.store) {
    return (
      <div className={`rounded-2xl border p-6 shadow-xs max-w-xl ${cardBg}`}>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2563eb] to-[#7c3aed] text-white flex items-center justify-center">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold">Create Your Own Bundle Store</h2>
            <p className="text-xs text-slate-500">
              Your store and all package prices will be created automatically—then you can adjust any price.
            </p>
          </div>
        </div>
        <form onSubmit={(e) => handleSaveStore(e, true)} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Store Name *</label>
            <input
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="e.g. Boss_Bundle"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Fast Delivery"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">WhatsApp Contact (Optional)</label>
            <input
              value={supportWhatsapp}
              onChange={(e) => setSupportWhatsapp(e.target.value)}
              placeholder="https://wa.me/233..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </div>
          <button
            type="submit"
            disabled={savingStore}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7c3aed] text-white font-bold text-sm cursor-pointer"
          >
            {savingStore ? 'Creating Store & Fixing Prices...' : 'Create Store Automatically'}
          </button>
        </form>
      </div>
    );
  }

  const store = data.store;
  const origin = window.location.origin;
  const primaryUrl = `${origin}/store/${store.slug}`;
  const recruitmentUrl = `${origin}/?ref=${data.recruitmentCode || ''}`;
  const buyCodeUrl = `${origin}/buy/${store.buy_code}`;

  // =====================================
  // EDIT STORE PAGE (exact match to video)
  // =====================================
  if (view === 'edit') {
    return (
      <div className="space-y-5">
        <div className="bg-gradient-to-r from-[#3b82f6] via-[#7c3aed] to-[#d946ef] rounded-2xl p-6 text-white flex items-center justify-between shadow-md">
          <div>
            <div className="flex items-center gap-2.5">
              <Pencil className="w-5 h-5" />
              <h2 className="text-2xl font-extrabold">Edit Store</h2>
            </div>
            <p className="text-xs text-white/85 mt-1">Update your store details and branding</p>
            <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-xs font-bold">
              <Store className="w-3.5 h-3.5" /> {store.store_name}
            </div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center">
            <Pencil className="w-5 h-5" />
          </div>
        </div>

        <form onSubmit={(e) => handleSaveStore(e, false)} className={`rounded-2xl border p-6 shadow-xs space-y-5 ${cardBg}`}>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Store Name *</label>
            <input
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Custom Domain <span className="text-slate-400 font-normal">(Optional)</span></label>
            <input
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              placeholder="e.g. data.mybrand.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Theme Color</label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-14 h-10 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white"
              />
              <span className="text-xs text-slate-400">Choose your store's primary color</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">WhatsApp Contact <span className="text-slate-400 font-normal">(Optional)</span></label>
            <input
              value={supportWhatsapp}
              onChange={(e) => setSupportWhatsapp(e.target.value)}
              placeholder="https://wa.me/233xxxxxxxxx"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
            <p className="text-[11px] text-slate-400 mt-1">Your WhatsApp contact link (e.g., https://wa.me/233xxxxxxxxx)</p>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">WhatsApp Community Link <span className="text-slate-400 font-normal">(Optional)</span></label>
            <input
              value={whatsappCommunityLink}
              onChange={(e) => setWhatsappCommunityLink(e.target.value)}
              placeholder="https://chat.whatsapp.com/..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
            <p className="text-[11px] text-slate-400 mt-1">Your WhatsApp community/group link</p>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Store Logo</label>
            {logoUrl && (
              <div className="mb-3">
                <p className="text-[11px] text-slate-400 mb-1.5">Current Logo:</p>
                <img src={logoUrl} alt="Store logo" className="w-36 h-36 object-cover rounded-xl border border-slate-200 shadow-xs" />
              </div>
            )}
            <label className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-slate-200 text-xs cursor-pointer bg-slate-50 text-slate-700">
              <span className="px-3 py-1 rounded-lg bg-white border border-slate-200 font-semibold">Choose File</span>
              <span>Upload a new logo to replace the current one</span>
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
            </label>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={savingStore}
              className="flex-1 py-3 rounded-xl bg-[#007bff] hover:bg-blue-700 text-white font-bold text-sm cursor-pointer disabled:opacity-60"
            >
              {savingStore ? 'Updating...' : 'Update Store'}
            </button>
            <button
              type="button"
              onClick={() => setView('overview')}
              className="px-6 py-3 rounded-xl bg-slate-600 hover:bg-slate-700 text-white font-bold text-sm cursor-pointer"
            >
              × Cancel
            </button>
          </div>
        </form>
      </div>
    );
  }

  // =====================================
  // MANAGE STORE PACKAGES PAGE (exact match to video)
  // =====================================
  if (view === 'packages') {
    return (
      <div className="space-y-5">
        <div className="bg-gradient-to-r from-[#2563eb] via-[#6d28d9] to-[#a855f7] rounded-2xl p-6 text-white shadow-md">
          <div className="flex items-center gap-3">
            <Package className="w-6 h-6" />
            <div>
              <h2 className="text-2xl font-extrabold">Manage Packages</h2>
              <p className="text-xs text-white/85">{store.store_name} — Add and manage packages in your store</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setAddPkgOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-[#007bff] hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Package
          </button>
          <button
            type="button"
            onClick={() => setView('overview')}
            className="px-4 py-2.5 rounded-xl bg-slate-600 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Store
          </button>
        </div>

        <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Show</span>
              <select
                value={entriesPerPage}
                onChange={(e) => { setEntriesPerPage(Number(e.target.value)); setPkgPage(1); }}
                className="px-2 py-1 rounded-lg border border-slate-200 text-slate-700 bg-white font-semibold"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span>entries</span>
            </div>

            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pkgSearch}
                onChange={(e) => { setPkgSearch(e.target.value); setPkgPage(1); }}
                placeholder="Search packages..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Network</th>
                  <th className="px-4 py-3">Volume (MB)</th>
                  <th className="px-4 py-3">Base Price</th>
                  <th className="px-4 py-3">Sub-Agent Price</th>
                  <th className="px-4 py-3">Your Price</th>
                  <th className="px-4 py-3">Profit</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedPackages.map((p: any, idx: number) => {
                  const profit = Math.max(0, Number(p.sale_price) - Number(p.base_price));
                  return (
                    <tr key={p.package_id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 text-slate-500">{(pkgPage - 1) * entriesPerPage + idx + 1}</td>
                      <td className="px-4 py-3">
                        <NetworkMiniBadge network={p.network} />
                      </td>
                      <td className="px-4 py-3 font-medium">{p.volume_gb * 1000}</td>
                      <td className="px-4 py-3 text-slate-600">{formatGHS(p.base_price)}</td>
                      <td className="px-4 py-3 text-slate-400">
                        {p.sub_agent_price ? formatGHS(p.sub_agent_price) : '—'}
                      </td>
                      <td className="px-4 py-3 font-extrabold text-emerald-600">{formatGHS(p.sale_price)}</td>
                      <td className="px-4 py-3 font-extrabold text-emerald-600">{formatGHS(profit)}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(p)}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold cursor-pointer ${
                            p.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {p.active ? '● Active' : '○ Inactive'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditPkgModal(p);
                              setEditPrice(String(p.sale_price));
                              setEditSubAgentPrice(p.sub_agent_price ? String(p.sub_agent_price) : '');
                              setEditActive(Boolean(p.active));
                            }}
                            title="Edit Price"
                            className="p-1.5 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePackage(p)}
                            title="Remove from store"
                            className="p-1.5 rounded-lg border border-red-200 text-red-500 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing {filteredPackages.length === 0 ? 0 : (pkgPage - 1) * entriesPerPage + 1} to{' '}
              {Math.min(pkgPage * entriesPerPage, filteredPackages.length)} of {filteredPackages.length} entries
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pkgPage <= 1}
                onClick={() => setPkgPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <span className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold">{pkgPage}</span>
              <button
                type="button"
                disabled={pkgPage >= totalPages}
                onClick={() => setPkgPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        </div>

        {/* Edit Package Price Modal */}
        {editPkgModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <form onSubmit={handleSaveSinglePackage} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl text-slate-800">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-base">
                  Fix Price — {editPkgModal.network} {editPkgModal.label}
                </h3>
                <button type="button" onClick={() => setEditPkgModal(null)} className="p-1 text-slate-400 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl flex justify-between">
                <span>Platform Base Price</span>
                <b>{formatGHS(editPkgModal.base_price)}</b>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Your Selling Price (GHS)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  min={editPkgModal.base_price}
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold"
                />
                <p className="text-xs text-emerald-600 font-bold mt-1">
                  Your Profit: +{formatGHS(Math.max(0, Number(editPrice || 0) - Number(editPkgModal.base_price)))}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Sub-Agent Price (Optional)</label>
                <input
                  type="number"
                  step="0.01"
                  value={editSubAgentPrice}
                  onChange={(e) => setEditSubAgentPrice(e.target.value)}
                  placeholder="Leave blank if none"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} />
                Active in my store
              </label>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer">
                Save Package Price
              </button>
            </form>
          </div>
        )}

        {/* Add Package Modal */}
        {addPkgOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <form onSubmit={handleAddPackage} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl text-slate-800">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-base">Add Package to Store</h3>
                <button type="button" onClick={() => setAddPkgOpen(false)} className="p-1 text-slate-400 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {missingCatalog.length === 0 ? (
                <p className="text-xs text-slate-500">All 48 platform packages are already in your store!</p>
              ) : (
                <>
                  <select
                    required
                    value={addPkgId}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setAddPkgId(id);
                      const found = missingCatalog.find((m: any) => m.id === id);
                      if (found) setAddPkgPrice(String(Math.ceil(Number(found.base_price) + 2)));
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs"
                  >
                    <option value="">Choose a package...</option>
                    {missingCatalog.map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.network} {m.label} (Base: {formatGHS(m.base_price)})
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    type="number"
                    step="0.01"
                    value={addPkgPrice}
                    onChange={(e) => setAddPkgPrice(e.target.value)}
                    placeholder="Your Selling Price (GHS)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold"
                  />
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer">
                    Add to Store
                  </button>
                </>
              )}
            </form>
          </div>
        )}
      </div>
    );
  }

  // =====================================
  // MY STORE OVERVIEW (exact match to video)
  // =====================================
  return (
    <div className="space-y-5">
      <div
        className="rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 shadow-md"
        style={{
          background: `linear-gradient(135deg, #2563eb 0%, ${store.accent_color || '#6d28d9'} 60%, #c026d3 100%)`,
        }}
      >
        <div>
          <div className="flex items-center gap-2.5">
            {store.logo_url ? (
              <img src={store.logo_url} alt="" className="w-9 h-9 rounded-xl object-cover border border-white/40" />
            ) : (
              <Store className="w-6 h-6" />
            )}
            <h2 className="text-2xl font-extrabold">{store.store_name}</h2>
          </div>
          <p className="text-xs text-white/85 mt-1">{store.tagline || 'Your personal data package store'}</p>
          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-xs font-bold">
            <span className={`w-2 h-2 rounded-full ${store.status === 'active' && store.admin_approved ? 'bg-emerald-400' : 'bg-amber-300'}`} />
            {store.admin_approved ? (store.status === 'active' ? 'Active' : store.status) : 'Paused by Admin'}
          </div>
        </div>
        <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center">
          <Store className="w-6 h-6" />
        </div>
      </div>

      {/* 3 KPI cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className={`rounded-2xl border p-5 shadow-xs flex items-center justify-between ${cardBg}`}>
          <div>
            <p className="text-xs text-slate-500">Total Packages</p>
            <p className="text-3xl font-extrabold mt-1">{data.stats.totalPackages}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">In your store</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center"><Package className="w-5 h-5" /></div>
        </div>
        <div className={`rounded-2xl border p-5 shadow-xs flex items-center justify-between ${cardBg}`}>
          <div>
            <p className="text-xs text-slate-500">Active Packages</p>
            <p className="text-3xl font-extrabold mt-1">{data.stats.activePackages}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Currently selling</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><CheckCircle2 className="w-5 h-5" /></div>
        </div>
        <div className={`rounded-2xl border p-5 shadow-xs flex items-center justify-between ${cardBg}`}>
          <div>
            <p className="text-xs text-slate-500">Total Earnings</p>
            <p className="text-3xl font-extrabold mt-1">{formatGHS(data.stats.totalEarnings)}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">All-time revenue</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><DollarSign className="w-5 h-5" /></div>
        </div>
      </div>

      {/* Store Links Card matching video */}
      <div className={`rounded-2xl border p-5 shadow-xs space-y-4 ${cardBg}`}>
        <h3 className="font-bold text-sm">Store Links</h3>

        <div>
          <label className="block text-xs text-slate-500 mb-1">
            Primary Store URL <span className="text-blue-600">(Store link)</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <input readOnly value={primaryUrl} className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 text-slate-800" />
            <button onClick={() => copy(primaryUrl)} className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => onOpenStorefront(store.slug)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              <ExternalLink className="w-3.5 h-3.5" /> Visit
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/50">
          <label className="block text-xs font-semibold text-slate-700">Sub-agent recruitment link</label>
          <div className="flex gap-2">
            <input readOnly value={recruitmentUrl} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-800" />
            <button onClick={() => copy(recruitmentUrl)} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer">Copy</button>
          </div>
          {onGoSubAgents && (
            <button type="button" onClick={onGoSubAgents} className="text-xs text-blue-600 font-semibold hover:underline cursor-pointer">
              Manage sub-agents
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
          <label className="block text-xs font-semibold text-slate-700">Buy Code</label>
          <div className="flex gap-2">
            <input readOnly value={store.buy_code} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold text-center text-xs bg-slate-50 text-slate-800" />
            <button onClick={() => copy(buyCodeUrl)} className="px-3.5 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold cursor-pointer">
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-purple-700">Customers can use: {buyCodeUrl}</p>
        </div>

        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
          <label className="block text-xs font-semibold text-slate-700">Alternate store link (by store name)</label>
          <div className="flex gap-2">
            <input readOnly value={primaryUrl} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 text-slate-800" />
            <button onClick={() => copy(primaryUrl)} className="px-3.5 py-2 rounded-xl bg-slate-600 text-white text-xs font-bold cursor-pointer">
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-slate-400">Fallback URL using store slug</p>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            onClick={() => setView('edit')}
            className="px-4 py-2.5 rounded-xl bg-[#007bff] hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit Store
          </button>
          <button
            onClick={() => setView('packages')}
            className="px-4 py-2.5 rounded-xl bg-[#7c3aed] hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Package className="w-3.5 h-3.5" /> Manage Packages
          </button>
          <button
            onClick={() => earningsRef.current?.scrollIntoView({ behavior: 'smooth' })}
            className="px-4 py-2.5 rounded-xl bg-[#00a859] hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <DollarSign className="w-3.5 h-3.5" /> View Earnings
          </button>
        </div>
      </div>

      {/* Shop Announcement Card matching video */}
      <div className={`rounded-2xl border p-5 shadow-xs space-y-2 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-indigo-600" /> Shop Announcement
          </h3>
          <button
            type="button"
            onClick={() => setEditingAnnouncement((e) => !e)}
            className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
          >
            {editingAnnouncement ? 'Close' : 'Edit'}
          </button>
        </div>
        <p className="text-xs text-slate-400">
          A popup on your shop for delays, hours, or a WhatsApp link. This is your shop's message, separate from admin advertisements.
        </p>
        {store.announcement && !editingAnnouncement && (
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-900">
            {store.announcement}
          </div>
        )}
        {editingAnnouncement && (
          <div className="space-y-2 pt-2">
            <textarea
              rows={2}
              value={announcementText}
              onChange={(e) => setAnnouncementText(e.target.value)}
              placeholder="e.g. Orders deliver in 5-10 mins! Contact us on WhatsApp if delayed."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={handleSaveAnnouncement}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
            >
              Save Announcement
            </button>
          </div>
        )}
      </div>

      {/* Recent Earnings Table matching video */}
      <div ref={earningsRef} className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 font-bold text-sm">$ Recent Earnings</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Package</th>
                <th className="px-4 py-3">Sale Price</th>
                <th className="px-4 py-3">Base Price</th>
                <th className="px-4 py-3">Profit</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.recentEarnings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No store sales yet. Share your Primary Store URL or Buy Code to start earning!
                  </td>
                </tr>
              ) : (
                data.recentEarnings.map((e: any) => (
                  <tr key={e.id} className="border-t border-slate-100">
                    <td className="px-4 py-3">{formatDateTime(e.created_at)}</td>
                    <td className="px-4 py-3 font-bold">{e.network} {e.package_label}</td>
                    <td className="px-4 py-3">{formatGHS(e.sale_price)}</td>
                    <td className="px-4 py-3">{formatGHS(e.base_price)}</td>
                    <td className="px-4 py-3 font-bold text-emerald-600">{formatGHS(e.agent_profit)}</td>
                    <td className="px-4 py-3 font-semibold">{e.status}</td>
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

export const SubAgentsView: React.FC<{ darkMode: boolean; onNotify: (msg: string) => void }> = ({ darkMode, onNotify }) => {
  const [data, setData] = useState<any>({ recruitmentCode: '', generatedCodes: [], recruits: [] });
  const [note, setNote] = useState('');
  const [generating, setGenerating] = useState(false);

  async function loadSubAgents() {
    const res = await api('/api/agent/sub-agents');
    setData(res);
  }

  useEffect(() => {
    loadSubAgents().catch(() => {});
  }, []);

  async function handleGenerateCode() {
    setGenerating(true);
    try {
      const res = await api<any>('/api/referrals/generate', {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      setNote('');
      onNotify(`Generated Agent Referral Code: ${res.referralCode}`);
      loadSubAgents();
    } catch (err: any) {
      onNotify(err.message);
    } finally {
      setGenerating(false);
    }
  }

  const link = `${window.location.origin}/?ref=${data.recruitmentCode}&role=agent`;
  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white flex items-center gap-3.5 shadow-md">
        <Users className="w-6 h-6" />
        <div>
          <h2 className="text-xl font-extrabold">Sub-agents & Agent Invites</h2>
          <p className="text-xs text-white/85">Generate referral codes for new agents and track your network</p>
        </div>
      </div>

      <div className={`rounded-2xl border p-5 shadow-xs space-y-4 ${cardBg}`}>
        <div>
          <h3 className="font-bold text-sm">Generate Agent Referral Code</h3>
          <p className="text-xs text-slate-400">New agents need a referral code from an existing agent to register. Generate one or share your link below.</p>
          <div className="flex flex-wrap gap-2 mt-2.5">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (e.g. Recruit name)"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-800"
            />
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateCode}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {generating ? 'Generating...' : '+ Generate Agent Referral Code'}
            </button>
          </div>
        </div>

        {(data.generatedCodes || []).length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-500">Generated Invite Codes</div>
            {data.generatedCodes.map((c: any) => {
              const inviteUrl = `${window.location.origin}/?ref=${c.code}&role=agent`;
              return (
                <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
                  <div>
                    <span className="font-mono font-black text-purple-700">{c.code}</span>
                    {c.note && <span className="ml-2 text-slate-500">({c.note})</span>}
                    <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                      {c.status === 'used' ? `Used by @${c.used_by_username || 'agent'}` : c.status}
                    </span>
                  </div>
                  {c.status === 'active' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard.writeText(c.code); onNotify(`Copied code ${c.code}`); }}
                        className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
                      >
                        Copy Code
                      </button>
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard.writeText(inviteUrl); onNotify('Agent invite link copied!'); }}
                        className="px-3 py-1 rounded-lg bg-purple-600 text-white font-bold cursor-pointer"
                      >
                        Copy Link
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <h3 className="font-bold text-sm">Your Permanent Recruitment Link</h3>
          <div className="flex gap-2">
            <input readOnly value={link} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 text-slate-800" />
            <button
              onClick={() => { navigator.clipboard.writeText(link); onNotify('Recruitment link copied!'); }}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
            >
              Copy
            </button>
          </div>
        </div>
      </div>

      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Recruit</th>
              <th className="px-4 py-3">Role / Status</th>
              <th className="px-4 py-3">Store</th>
              <th className="px-4 py-3">Sales</th>
              <th className="px-4 py-3">GHS Sold</th>
            </tr>
          </thead>
          <tbody>
            {data.recruits.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-400">No sub-agents yet. Share your recruitment link.</td></tr>
            ) : (
              data.recruits.map((r: any) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-semibold">{r.username} ({r.email})</td>
                  <td className="px-4 py-3 uppercase">{r.role} • {r.status}</td>
                  <td className="px-4 py-3">{r.store_name || '—'}</td>
                  <td className="px-4 py-3">{r.sales_count}</td>
                  <td className="px-4 py-3 font-bold">{formatGHS(r.ghs_sold)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const WithdrawRewardsView: React.FC<{ darkMode: boolean; onNotify: (msg: string, isError?: boolean) => void }> = ({ darkMode, onNotify }) => {
  const [data, setData] = useState<any>(null);
  const [withdrawalType, setWithdrawalType] = useState('Mobile Money');
  const [momoNetwork, setMomoNetwork] = useState('MTN MoMo');
  const [momoNumber, setMomoNumber] = useState('');
  const [momoName, setMomoName] = useState('');
  const [amount, setAmount] = useState('');

  async function load() {
    const res = await api<any>('/api/agent/withdrawals');
    setData(res);
  }
  useEffect(() => { load().catch(() => {}); }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/agent/withdrawals', {
        method: 'POST',
        body: JSON.stringify({ withdrawalType, momoNetwork, momoNumber, momoName, amount: Number(amount) }),
      });
      onNotify('Withdrawal request submitted!');
      setAmount('');
      load();
    } catch (err: any) {
      onNotify(err.message, true);
    }
  }

  const cardBg = darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-100 text-slate-800';
  if (!data) return <div className="p-8 text-center text-xs text-slate-400">Loading rewards...</div>;

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-2xl p-6 text-white flex items-center gap-3.5 shadow-md">
        <Wallet className="w-6 h-6" />
        <div>
          <h2 className="text-xl font-extrabold">Withdraw Rewards</h2>
          <p className="text-xs text-white/85">Cash out your store profits and referral bonuses safely</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Available Earnings</p><p className="text-2xl font-extrabold mt-1">{formatGHS(data.availableEarnings)}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Withdrawal Balance</p><p className="text-2xl font-extrabold mt-1 text-emerald-600">{formatGHS(data.withdrawalBalance)}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}><p className="text-xs text-slate-500">Maturity Goal</p><p className="text-2xl font-extrabold mt-1">{formatGHS(data.maturityGoal)}</p></div>
        <div className={`rounded-2xl border p-4 shadow-xs ${cardBg}`}>
          <p className="text-xs text-slate-500">Maturity Status</p>
          <p className="text-sm font-bold mt-1 text-amber-600">Progress {data.progressPct}%</p>
          <div className="w-full bg-slate-200 rounded-full h-2 mt-2">
            <div className="bg-blue-600 h-2 rounded-full" style={{ width: `${data.progressPct}%` }} />
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className={`rounded-2xl border p-5 shadow-xs space-y-4 ${cardBg}`}>
        <h3 className="font-bold text-sm">Request Withdrawal</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select value={withdrawalType} onChange={(e) => setWithdrawalType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800">
            <option value="Mobile Money">Mobile Money</option>
            <option value="Wallet Credit">Transfer to BOSS_BUNDLE Wallet</option>
          </select>
          {withdrawalType === 'Mobile Money' && (
            <>
              <select value={momoNetwork} onChange={(e) => setMomoNetwork(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800">
                <option value="MTN MoMo">MTN MoMo</option>
                <option value="Telecel Cash">Telecel Cash</option>
                <option value="AT Money">AT Money</option>
              </select>
              <input required value={momoNumber} onChange={(e) => setMomoNumber(e.target.value)} placeholder="MoMo Number" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
            </>
          )}
          <input required type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (GHS)" className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800" />
        </div>
        <button type="submit" className="px-5 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer">
          Submit Withdrawal Request
        </button>
      </form>

      <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
        <div className="p-4 border-b border-slate-100 font-bold text-sm">Withdrawal History</div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-500 uppercase">
            <tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Destination</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th></tr>
          </thead>
          <tbody>
            {data.withdrawals.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No withdrawal requests yet.</td></tr>
            ) : (
              data.withdrawals.map((w: any) => (
                <tr key={w.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">{formatDateTime(w.created_at)}</td>
                  <td className="px-4 py-3">{w.withdrawal_type}</td>
                  <td className="px-4 py-3">{w.momo_number || 'Wallet'}</td>
                  <td className="px-4 py-3 font-bold">{formatGHS(w.amount)}</td>
                  <td className="px-4 py-3 font-semibold">{w.status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
