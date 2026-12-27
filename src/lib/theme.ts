import { ThemeMode } from '../types';

const STORAGE_KEY = 'boss_bundle_theme';

export function getSavedTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'white' || raw === 'black' || raw === 'blue') return raw;
  } catch {
    // ignore storage errors
  }
  return 'white';
}

export function saveTheme(theme: ThemeMode) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function getThemeClasses(theme: ThemeMode) {
  if (theme === 'black') {
    return {
      isDark: true,
      pageBg: 'bg-[#070b14] text-slate-100',
      surfaceBg: 'bg-slate-900 border-slate-800 text-slate-100',
      subSurfaceBg: 'bg-slate-950/70 border-slate-800 text-slate-200',
      headerBg: 'bg-slate-950/95 border-slate-800 text-slate-100',
      sidebarBg: 'bg-slate-950 border-slate-800 text-slate-200',
      mutedText: 'text-slate-400',
      inputBg: 'bg-slate-800 border-slate-700 text-white placeholder-slate-400',
      tableHeadBg: 'bg-slate-950/70 text-slate-400',
      rowHover: 'hover:bg-slate-800/70',
      divider: 'divide-slate-800 border-slate-800',
      navIdle: 'text-slate-300 hover:bg-slate-800',
      navActive: 'bg-blue-600/20 text-blue-300 font-bold',
    };
  }
  if (theme === 'blue') {
    return {
      isDark: true,
      pageBg: 'bg-gradient-to-br from-[#0b1f52] via-[#102e7a] to-[#0a1b47] text-white',
      surfaceBg: 'bg-[#13327e]/90 border-blue-400/25 text-white',
      subSurfaceBg: 'bg-[#0d245e]/85 border-blue-400/25 text-blue-50',
      headerBg: 'bg-[#0c2259]/95 border-blue-400/25 text-white',
      sidebarBg: 'bg-[#091b47] border-blue-400/25 text-blue-50',
      mutedText: 'text-blue-200',
      inputBg: 'bg-[#0d245e] border-blue-400/35 text-white placeholder-blue-200/70',
      tableHeadBg: 'bg-[#0a1d4d] text-blue-200',
      rowHover: 'hover:bg-blue-800/40',
      divider: 'divide-blue-400/20 border-blue-400/20',
      navIdle: 'text-blue-100 hover:bg-blue-800/60',
      navActive: 'bg-white text-blue-900 font-bold shadow-xs',
    };
  }
  return {
    isDark: false,
    pageBg: 'bg-[#f4f6fb] text-slate-800',
    surfaceBg: 'bg-white border-slate-100 text-slate-800',
    subSurfaceBg: 'bg-slate-50 border-slate-200 text-slate-700',
    headerBg: 'bg-white/95 border-slate-200/80 text-slate-800',
    sidebarBg: 'bg-white border-slate-200/80 text-slate-600',
    mutedText: 'text-slate-500',
    inputBg: 'bg-white border-slate-200 text-slate-800 placeholder-slate-400',
    tableHeadBg: 'bg-slate-50 text-slate-500',
    rowHover: 'hover:bg-slate-50/70',
    divider: 'divide-slate-100 border-slate-100',
    navIdle: 'text-slate-600 hover:bg-slate-50',
    navActive: 'bg-[#eef4ff] text-[#2563eb] font-bold',
  };
}
