import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, MessageCircle, Search, Shield, Store, Wifi, Zap } from 'lucide-react';
import { ThemeMode } from '../types';
import { TopTickerBar } from '../components/TopTickerBar';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { OrderTrackerModal } from '../components/OrderTracker';

interface WelcomePageProps {
  onJoinNow: (mode?: 'login' | 'register', accountType?: 'user' | 'agent') => void;
  onGoAdmin: () => void;
  whatsappUrl?: string;
  whatsappPhone?: string;
  tickerText?: string;
  theme?: ThemeMode;
  onChangeTheme?: (t: ThemeMode) => void;
}

const SLIDES = [
  {
    image: '/images/slide-1.jpg',
    badge: 'Fast Mobile Checkout',
    caption: 'Buy MTN, Telecel & AT data bundles anytime in seconds.',
  },
  {
    image: '/images/slide-2.jpg',
    badge: 'Built for Agents & Resellers',
    caption: 'Launch your own bundle storefront and earn profit on every order.',
  },
  {
    image: '/images/slide-3.jpg',
    badge: 'Instant Bundle Delivery',
    caption: 'Affordable packages with non-expiry data and 24/7 support.',
  },
];

export const WelcomePage: React.FC<WelcomePageProps> = ({
  onJoinNow,
  onGoAdmin,
  whatsappUrl = 'https://wa.me/233536072060',
  whatsappPhone = '0536072060',
  tickerText,
  theme = 'white',
  onChangeTheme,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [trackerOpen, setTrackerOpen] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SLIDES.length);
    }, 4500);
    return () => clearInterval(timer);
  }, []);

  const prevSlide = () => setActiveIndex((prev) => (prev - 1 + SLIDES.length) % SLIDES.length);
  const nextSlide = () => setActiveIndex((prev) => (prev + 1) % SLIDES.length);

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-slate-950 text-white flex flex-col justify-between">
      <div className="relative z-30">
        <TopTickerBar text={tickerText} onOpenUpdatesUrl={whatsappUrl} />
      </div>

      {/* Full-Screen Slideshow Background */}
      <div className="absolute inset-0 z-0">
        {SLIDES.map((slide, idx) => (
          <div
            key={slide.image}
            className={`absolute inset-0 transition-all duration-1000 ease-out ${
              idx === activeIndex ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
            }`}
          >
            <img
              src={slide.image}
              alt={slide.caption}
              className="w-full h-full object-cover object-center"
            />
          </div>
        ))}
        {/* Dark atmospheric overlay for bold readability */}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/55 to-slate-950/90" />
        <div className="absolute inset-0 bg-gradient-to-r from-blue-950/40 via-transparent to-purple-950/40" />
      </div>

      {/* Top Navigation Bar */}
      <header className="relative z-20 max-w-6xl w-full mx-auto px-5 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563eb] to-[#6366f1] flex items-center justify-center font-black text-base shadow-lg">
            BB
          </div>
          <div>
            <span className="font-black text-lg tracking-tight block leading-none">BOSS_BUNDLE</span>
            <span className="text-[11px] text-blue-200 font-medium">Data Bundles & Agent Platform</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onChangeTheme && <ThemeSwitcher theme={theme} onChange={onChangeTheme} compact />}
          <button
            type="button"
            onClick={() => setTrackerOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-blue-600/90 hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            Track Order
          </button>
          <button
            type="button"
            onClick={() => onJoinNow('login', 'user')}
            className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-xs font-bold transition cursor-pointer"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={onGoAdmin}
            className="px-3.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-900 border border-white/15 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Admin</span>
          </button>
        </div>
      </header>

      {/* Center Hero Section: Bold "WELCOME TO BOSS_BUNDLE" + Middle "JOIN NOW" */}
      <main className="relative z-20 flex-1 flex items-center justify-center px-4 py-8">
        <div className="max-w-3xl w-full text-center space-y-6">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-bold tracking-wide uppercase text-blue-100">
            <Wifi className="w-3.5 h-3.5 text-sky-300" />
            <span>{SLIDES[activeIndex].badge}</span>
          </div>

          <h1 className="text-4xl sm:text-6xl lg:text-7xl font-black tracking-tight uppercase leading-[1.05] drop-shadow-xl">
            WELCOME TO{' '}
            <span className="bg-gradient-to-r from-sky-300 via-blue-400 to-purple-300 bg-clip-text text-transparent">
              BOSS_BUNDLE
            </span>
          </h1>

          <p className="text-sm sm:text-lg text-slate-200 max-w-xl mx-auto font-medium drop-shadow">
            {SLIDES[activeIndex].caption}
          </p>

          {/* Centered JOIN NOW CTA */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={() => onJoinNow('register', 'user')}
              className="px-10 py-4 rounded-2xl bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] hover:scale-[1.03] active:scale-[0.99] text-white font-black text-base sm:text-lg uppercase tracking-wider shadow-2xl shadow-blue-600/40 flex items-center gap-2.5 transition cursor-pointer"
            >
              JOIN NOW
              <ArrowRight className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => onJoinNow('register', 'agent')}
              className="px-6 py-4 rounded-2xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/30 text-white font-bold text-sm flex items-center gap-2 transition cursor-pointer"
            >
              <Store className="w-4 h-4 text-emerald-300" />
              Register as Agent
            </button>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-5 text-xs text-slate-300 font-medium">
            <span className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-300" /> MTN • Telecel • AT
            </span>
            <span>•</span>
            <span>Non-Expiry Bundles</span>
            <span>•</span>
            <span>Paystack & Mobile Money Ready</span>
          </div>

          <div className="pt-1 flex justify-center">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold backdrop-blur-md transition"
            >
              <MessageCircle className="w-4 h-4 text-emerald-300" />
              Official WhatsApp Updates Channel ({whatsappPhone})
            </a>
          </div>
        </div>
      </main>

      {/* Bottom Slideshow Controls & Dots */}
      <footer className="relative z-20 max-w-6xl w-full mx-auto px-5 py-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {SLIDES.map((s, idx) => (
            <button
              key={s.image}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`Slide ${idx + 1}`}
              className={`h-2.5 rounded-full transition-all cursor-pointer ${
                idx === activeIndex ? 'w-8 bg-white' : 'w-2.5 bg-white/40 hover:bg-white/70'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevSlide}
            aria-label="Previous slide"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center transition cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={nextSlide}
            aria-label="Next slide"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center transition cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </footer>

      <OrderTrackerModal
        open={trackerOpen}
        theme={theme}
        onClose={() => setTrackerOpen(false)}
      />
    </div>
  );
};
