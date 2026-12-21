import React from 'react';

export function getNetworkButtonClass(network: string): string {
  switch (network) {
    case 'TELECEL':
      return 'bg-[#dc2626] hover:bg-[#b91c1c] text-white';
    case 'MTN':
      return 'bg-[#eab308] hover:bg-[#ca8a04] text-white';
    case 'AT - BigTime':
      return 'bg-[#4f46e5] hover:bg-[#4338ca] text-white';
    case 'AT - iShare':
    default:
      return 'bg-[#1d4ed8] hover:bg-[#1e40af] text-white';
  }
}

export function getNetworkHeaderGradient(network: string): string {
  switch (network) {
    case 'TELECEL':
      return 'bg-gradient-to-br from-[#00b4c6] to-[#0096a8]';
    case 'MTN':
      return 'bg-gradient-to-br from-[#00a8e8] to-[#0090c8]';
    case 'AT - BigTime':
    case 'AT - iShare':
    default:
      return 'bg-gradient-to-br from-[#00b4e8] to-[#009ad6]';
  }
}

export const NetworkBanner: React.FC<{ network: string }> = ({ network }) => {
  const headerClass = getNetworkHeaderGradient(network);

  return (
    <div className={`${headerClass} px-5 py-6 flex flex-col items-center justify-center text-white rounded-t-2xl relative overflow-hidden`}>
      <div className="mb-2.5 flex items-center justify-center">
        {network === 'MTN' ? (
          <div className="w-12 h-9 rounded-lg bg-[#facc15] flex items-center justify-center shadow-sm border border-yellow-300">
            <span className="px-2 py-0.5 rounded-full border border-slate-900 text-[10px] font-black tracking-tight text-slate-900">
              MTN
            </span>
          </div>
        ) : network === 'TELECEL' ? (
          <div className="w-12 h-9 rounded-lg bg-white flex flex-col items-center justify-center shadow-sm px-1">
            <div className="w-4 h-4 rounded-full bg-[#e60000] text-white text-[9px] font-black flex items-center justify-center leading-none">
              t
            </div>
            <span className="text-[7px] font-bold text-[#e60000] tracking-tight leading-none mt-0.5">
              telecel
            </span>
          </div>
        ) : (
          <div className="w-12 h-9 rounded-lg bg-white flex items-center justify-center shadow-sm px-1">
            <span className="text-[11px] font-black tracking-tight">
              <span className="text-[#ef4444]">a</span>
              <span className="text-[#1e3a8a]">t</span>
              <span className="text-[7px] text-[#0284c7] ml-0.5 font-semibold">life</span>
            </span>
          </div>
        )}
      </div>
      <h3 className="text-base font-bold tracking-tight text-white leading-tight">{network}</h3>
      <p className="text-xs text-white/90 font-medium mt-0.5">Data Bundle</p>
    </div>
  );
};
