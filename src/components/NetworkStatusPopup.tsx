import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HeartHandshake,
  MessageCircle,
  Search,
  ShieldCheck,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { NetworkMonitorStatus, ThemeMode } from '../types';
import { getThemeClasses } from '../lib/theme';

const DISPLAY_NETWORKS = ['MTN', 'TELECEL', 'AT - iShare', 'AT - BigTime'];

function networkBadgeStyle(status?: string) {
  if (status === 'outage') return 'bg-red-500/15 text-red-600 border-red-400/40';
  if (status === 'maintenance') return 'bg-amber-500/15 text-amber-700 border-amber-400/40';
  if (status === 'delayed' || status === 'degraded') return 'bg-orange-500/15 text-orange-700 border-orange-400/40';
  return 'bg-emerald-500/15 text-emerald-700 border-emerald-400/40';
}

export const NetworkStatusPopup: React.FC<{
  open: boolean;
  status: NetworkMonitorStatus | null;
  theme?: ThemeMode;
  whatsappUrl?: string;
  supportPhone?: string;
  onAcknowledge: () => void;
  onOpenTrackOrder?: () => void;
}> = ({
  open,
  status,
  theme = 'white',
  whatsappUrl = 'https://wa.me/233536072060',
  supportPhone = '0536072060',
  onAcknowledge,
  onOpenTrackOrder,
}) => {
  if (!open || !status) return null;

  const tc = getThemeClasses(theme);
  const isCritical = status.overallStatus === 'outage';
  const isMaintenance = status.overallStatus === 'maintenance';

  const headerGradient = isCritical
    ? 'from-rose-600 via-red-600 to-orange-600'
    : isMaintenance
      ? 'from-amber-600 via-orange-600 to-amber-500'
      : 'from-blue-600 via-indigo-600 to-amber-600';

  const StatusIcon = isCritical ? AlertTriangle : isMaintenance ? Wrench : Clock;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="network-status-modal-title"
        className={`w-full max-w-lg rounded-3xl shadow-2xl border overflow-hidden ${tc.surfaceBg}`}
      >
        {/* Warm, transparent header */}
        <div className={`bg-gradient-to-r ${headerGradient} p-5 text-white relative`}>
          <button
            type="button"
            onClick={onAcknowledge}
            aria-label="Close network notice"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3.5 pr-8">
            <div className="w-11 h-11 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
              <StatusIcon className="w-6 h-6" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 text-[10px] font-black uppercase tracking-wider mb-1.5">
                <Wifi className="w-3 h-3" /> Live Telecom &amp; Supplier Monitor
              </div>
              <h2 id="network-status-modal-title" className="text-base sm:text-lg font-black leading-snug">
                {status.headline}
              </h2>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 text-xs sm:text-sm">
          <div className={`p-4 rounded-2xl border leading-relaxed ${tc.subSurfaceBg}`}>
            <p className="font-medium">{status.message}</p>
            {status.sampleDelays && status.sampleDelays.length > 0 && (
              <p className={`mt-2 text-[11px] font-semibold ${tc.mutedText}`}>
                Recent supplier timing note: {status.sampleDelays.join(' • ')}
              </p>
            )}
          </div>

          {/* Live network breakdown */}
          <div>
            <div className={`text-[11px] font-extrabold uppercase tracking-wider mb-2 ${tc.mutedText}`}>
              Current Network Status
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DISPLAY_NETWORKS.map((net) => {
                const info = status.networks?.[net] || { status: 'operational', label: 'Normal Speed' };
                const isHealthy = info.status === 'operational';
                return (
                  <div
                    key={net}
                    className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${networkBadgeStyle(info.status)}`}
                  >
                    <span className="font-extrabold truncate">{net}</span>
                    <span className="inline-flex items-center gap-1 font-bold text-[11px] shrink-0">
                      {isHealthy ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                      {info.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Empathetic reassurance list */}
          {status.reassurancePoints && status.reassurancePoints.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-600">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Our Promise While This Resolves</span>
              </div>
              <ul className="space-y-1.5 text-xs">
                {status.reassurancePoints.map((pt, i) => (
                  <li key={i} className={`flex items-start gap-2 ${tc.mutedText}`}>
                    <HeartHandshake className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={onAcknowledge}
              className="flex-1 py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs sm:text-sm cursor-pointer shadow-sm transition"
            >
              I Understand, Continue to Dashboard
            </button>
            <div className="flex gap-2">
              {onOpenTrackOrder && (
                <button
                  type="button"
                  onClick={() => {
                    onAcknowledge();
                    onOpenTrackOrder();
                  }}
                  className={`px-3.5 py-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${tc.inputBg}`}
                >
                  <Search className="w-3.5 h-3.5" /> Track
                </button>
              )}
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2.5 rounded-xl bg-[#00a859] hover:bg-[#00944e] text-white font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Help ({supportPhone})
              </a>
            </div>
          </div>

          <div className={`text-[10px] text-center ${tc.mutedText}`}>
            Checked live against {status.supplierName} • {new Date(status.checkedAt).toLocaleTimeString()}
          </div>
        </div>
      </div>
    </div>
  );
};

export const NetworkStatusBanner: React.FC<{
  status: NetworkMonitorStatus | null;
  onOpenPopup: () => void;
}> = ({ status, onOpenPopup }) => {
  if (!status || !status.hasAlert) return null;

  const isCritical = status.overallStatus === 'outage';
  const isMaintenance = status.overallStatus === 'maintenance';

  return (
    <div
      className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs ${
        isCritical
          ? 'bg-rose-50 border-rose-300 text-rose-900'
          : isMaintenance
            ? 'bg-amber-50 border-amber-300 text-amber-900'
            : 'bg-blue-50 border-blue-200 text-blue-900'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
            isCritical ? 'bg-rose-600 text-white' : isMaintenance ? 'bg-amber-500 text-slate-950' : 'bg-blue-600 text-white'
          }`}
        >
          {isMaintenance ? <Wrench className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
        </div>
        <div className="min-w-0">
          <div className="font-black truncate">{status.headline}</div>
          <div className="text-[11px] opacity-85 truncate">
            {status.affectedNetworks?.length
              ? `Affected: ${status.affectedNetworks.join(', ')}`
              : 'Live supplier notice active'}
            {status.supplierSpeedNotice ? ` • ${status.supplierSpeedNotice}` : ''}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenPopup}
        className={`px-3 py-1.5 rounded-xl font-bold cursor-pointer shrink-0 ${
          isCritical
            ? 'bg-rose-600 text-white'
            : isMaintenance
              ? 'bg-amber-600 text-white'
              : 'bg-blue-600 text-white'
        }`}
      >
        Read Full Update
      </button>
    </div>
  );
};
