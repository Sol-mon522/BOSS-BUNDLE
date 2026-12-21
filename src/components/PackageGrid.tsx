import React, { useMemo, useState } from 'react';
import { Wifi, Search, LayoutGrid, List, CheckCircle2, ShoppingCart } from 'lucide-react';
import { DataPackage } from '../types';
import { formatGHS } from '../lib/api';
import { NetworkBanner, getNetworkButtonClass } from './NetworkBadge';

interface PackageGridProps {
  packages: DataPackage[];
  onBuyNow: (pkg: DataPackage) => void;
  onAddToCart?: (pkg: DataPackage) => void;
  darkMode?: boolean;
  accentColor?: string;
}

const NETWORKS = ['All', 'AT - iShare', 'TELECEL', 'MTN', 'AT - BigTime'];

export const PackageGrid: React.FC<PackageGridProps> = ({
  packages,
  onBuyNow,
  onAddToCart,
  darkMode = false,
}) => {
  const [search, setSearch] = useState('');
  const [selectedNetwork, setSelectedNetwork] = useState('All');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const filtered = useMemo(() => {
    return packages.filter((p) => {
      if (selectedNetwork !== 'All' && p.network !== selectedNetwork) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.network.toLowerCase().includes(q) ||
          p.label.toLowerCase().includes(q) ||
          String(p.price).includes(q)
        );
      }
      return true;
    });
  }, [packages, selectedNetwork, search]);

  return (
    <div className="space-y-6">
      {/* Header Filter Bar matching video */}
      <div className="bg-gradient-to-r from-[#2563eb] via-[#3b5bdb] to-[#4f46e5] rounded-2xl p-4 shadow-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-white">
          <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
            <Wifi className="w-4 h-4 text-white" />
          </div>
          <h2 className="font-bold text-base sm:text-lg tracking-tight">Data Packages</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end">
          <div className="relative min-w-[180px] sm:w-56">
            <Search className="w-4 h-4 text-white/70 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search packages..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-white/15 border border-white/25 text-white placeholder-white/70 text-sm focus:outline-none focus:bg-white/25"
            />
          </div>

          <div className="flex items-center bg-white/15 rounded-lg p-0.5 border border-white/20">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                viewMode === 'grid' ? 'bg-white text-blue-700 shadow-sm' : 'text-white hover:bg-white/10'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                viewMode === 'list' ? 'bg-white text-blue-700 shadow-sm' : 'text-white hover:bg-white/10'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {NETWORKS.map((net) => (
              <button
                key={net}
                type="button"
                onClick={() => setSelectedNetwork(net)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition border ${
                  selectedNetwork === net
                    ? 'bg-white text-blue-700 border-white shadow-sm'
                    : 'bg-white/15 text-white border-white/20 hover:bg-white/25'
                }`}
              >
                {net}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center ${darkMode ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-white border-slate-200 text-slate-500'}`}>
          No data packages match your search.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filtered.map((pkg) => (
            <div
              key={pkg.id}
              className={`rounded-2xl border shadow-sm hover:shadow-lg transition-all duration-200 flex flex-col overflow-hidden ${
                darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'
              }`}
            >
              <NetworkBanner network={pkg.network} />

              <div className="p-6 flex-1 flex flex-col items-center text-center">
                <span className="inline-flex items-center px-3.5 py-1 rounded-full text-xs font-bold bg-[#00a896] text-white mb-4 shadow-xs">
                  {pkg.label} - {formatGHS(pkg.price)}
                </span>

                <div className={`text-3xl font-extrabold tracking-tight mb-1 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                  {pkg.label}
                </div>
                <p className={`text-xs mb-5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Only {formatGHS(pkg.price)} - Valid forever
                </p>

                <ul className={`w-full space-y-2 text-xs mb-6 text-left max-w-[200px] mx-auto ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>No expiry date</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Instant delivery</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>24/7 support</span>
                  </li>
                </ul>

                <div className="w-full flex items-center gap-2 mt-auto">
                  <button
                    type="button"
                    onClick={() => onBuyNow(pkg)}
                    className={`flex-1 py-2.5 px-4 rounded-xl font-bold text-xs uppercase tracking-wide flex items-center justify-center gap-2 shadow-sm transition cursor-pointer ${getNetworkButtonClass(
                      pkg.network
                    )}`}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    BUY NOW
                  </button>
                  {onAddToCart && (
                    <button
                      type="button"
                      onClick={() => onAddToCart(pkg)}
                      title="Add to Cart"
                      className={`p-2.5 rounded-xl border transition cursor-pointer ${
                        darkMode
                          ? 'border-slate-600 text-slate-200 hover:bg-slate-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      +
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={`rounded-2xl border overflow-hidden shadow-sm ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-200'}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className={`text-xs uppercase ${darkMode ? 'bg-slate-900/50 text-slate-400' : 'bg-slate-50 text-slate-500'}`}>
                <tr>
                  <th className="px-5 py-3.5">Network</th>
                  <th className="px-5 py-3.5">Package</th>
                  <th className="px-5 py-3.5">Validity</th>
                  <th className="px-5 py-3.5">Price</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filtered.map((pkg) => (
                  <tr key={pkg.id} className={darkMode ? 'hover:bg-slate-700/40' : 'hover:bg-slate-50/70'}>
                    <td className="px-5 py-3.5 font-semibold">{pkg.network}</td>
                    <td className="px-5 py-3.5 font-bold text-base">{pkg.label}</td>
                    <td className="px-5 py-3.5 text-emerald-600 font-medium">Valid forever</td>
                    <td className="px-5 py-3.5 font-bold">{formatGHS(pkg.price)}</td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => onBuyNow(pkg)}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${getNetworkButtonClass(
                          pkg.network
                        )}`}
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        BUY NOW
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
