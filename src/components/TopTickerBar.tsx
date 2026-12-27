import React from 'react';
import { Sparkles } from 'lucide-react';

const DEFAULT_TICKER =
  "🔥 WELCOME TO BOSS_BUNDLE — GHANA'S #1 INSTANT NON-EXPIRY DATA PLUG! ⚡ Fast MTN, Telecel & AirtelTigo Bundles at Unbeatable Prices • 💳 Pay Directly Per Order via Paystack MoMo Prompt (No Wallet Funding Needed!) • 🛡️ Auto-Retry & 100% Paystack Refund Guarantee • 📦 Track Any Order Live Anytime • 📢 Official WhatsApp Updates: 0536072060";

export const TopTickerBar: React.FC<{ text?: string; onOpenUpdatesUrl?: string }> = ({
  text,
  onOpenUpdatesUrl = 'https://wa.me/233536072060',
}) => {
  const msg = (text || '').trim() || DEFAULT_TICKER;
  return (
    <div className="w-full bg-gradient-to-r from-[#0f172a] via-[#1d4ed8] to-[#7c3aed] text-white border-b border-white/15 boss-marquee-wrap overflow-hidden">
      <div className="flex items-center h-9 px-3 gap-3">
        <a
          href={onOpenUpdatesUrl}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-[10px] uppercase tracking-wider shadow-xs hover:bg-amber-300 transition"
        >
          <Sparkles className="w-3 h-3" />
          Live Updates
        </a>
        <div className="flex-1 overflow-hidden whitespace-nowrap">
          <div className="animate-boss-marquee text-xs font-bold tracking-wide">
            <span className="pr-14">{msg}</span>
            <span className="pr-14" aria-hidden="true">{msg}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
