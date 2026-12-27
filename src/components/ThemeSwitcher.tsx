import React from 'react';
import { ThemeMode } from '../types';

interface ThemeSwitcherProps {
  theme: ThemeMode;
  onChange: (theme: ThemeMode) => void;
  compact?: boolean;
}

const OPTIONS: { id: ThemeMode; label: string; dotClass: string }[] = [
  { id: 'white', label: 'White', dotClass: 'bg-white border-slate-300' },
  { id: 'black', label: 'Black', dotClass: 'bg-slate-950 border-slate-500' },
  { id: 'blue', label: 'Blue', dotClass: 'bg-blue-600 border-blue-300' },
];

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({ theme, onChange, compact = false }) => {
  return (
    <div
      className={`inline-flex items-center gap-1 p-1 rounded-xl border ${
        theme === 'white'
          ? 'bg-slate-100 border-slate-200'
          : theme === 'black'
            ? 'bg-slate-900 border-slate-700'
            : 'bg-[#0a1d4d] border-blue-400/30'
      }`}
      title="Choose background color"
    >
      {OPTIONS.map((opt) => {
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
              active
                ? 'bg-blue-600 text-white shadow-xs'
                : theme === 'white'
                  ? 'text-slate-600 hover:bg-white'
                  : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-full border ${opt.dotClass}`} />
            {!compact && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
};
