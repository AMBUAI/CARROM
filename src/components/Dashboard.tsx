import React from 'react';
import { BookOpen, Bot, ChevronRight, Settings, Users } from 'lucide-react';
import { FullscreenButton } from './FullscreenButton.tsx';

interface DashboardProps {
  onSelectBot: () => void;
  onSelectMultiplayer: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
}

const CarromEmblemBoard: React.FC = () => (
  <div className="relative w-full max-w-[260px] sm:max-w-[310px] mx-auto">
    <div
      aria-hidden="true"
      className="absolute -inset-6 rounded-full bg-amber-600/10 blur-2xl pointer-events-none"
    />
    <svg
      viewBox="0 0 320 320"
      className="relative w-full drop-shadow-[0_28px_52px_rgba(0,0,0,0.72)]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="dashFrameGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5B331C" />
          <stop offset="50%" stopColor="#391E10" />
          <stop offset="100%" stopColor="#211008" />
        </linearGradient>
        <radialGradient id="dashWoodSurface" cx="50%" cy="50%" r="72%">
          <stop offset="0%" stopColor="#F8E8CC" />
          <stop offset="65%" stopColor="#ECD2A6" />
          <stop offset="100%" stopColor="#DCBA82" />
        </radialGradient>
      </defs>

      {/* Rosewood Frame */}
      <rect
        x="4"
        y="4"
        width="312"
        height="312"
        rx="26"
        fill="url(#dashFrameGrad)"
        stroke="#E5AF56"
        strokeOpacity="0.34"
        strokeWidth="1.8"
      />
      {/* Playing Surface */}
      <rect
        x="24"
        y="24"
        width="272"
        height="272"
        rx="8"
        fill="url(#dashWoodSurface)"
        stroke="#1C0E07"
        strokeWidth="3.5"
      />

      {/* 4 Corner Pockets */}
      {[
        [38, 38],
        [282, 38],
        [38, 282],
        [282, 282],
      ].map(([cx, cy], idx) => (
        <g key={idx}>
          <circle cx={cx} cy={cy} r="13" fill="#4E2D1A" />
          <circle cx={cx} cy={cy} r="11" fill="#0B0705" />
        </g>
      ))}

      {/* 4-Side Baselines */}
      <line x1="68" y1="252" x2="252" y2="252" stroke="#2B1B12" strokeWidth="1.5" />
      <line x1="68" y1="68" x2="252" y2="68" stroke="#2B1B12" strokeWidth="1.5" />
      <line x1="68" y1="68" x2="68" y2="252" stroke="#2B1B12" strokeWidth="1.5" />
      <line x1="252" y1="68" x2="252" y2="252" stroke="#2B1B12" strokeWidth="1.5" />

      {[
        [68, 252],
        [252, 252],
        [68, 68],
        [252, 68],
      ].map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r="5"
          fill="#B91C1C"
          stroke="#2B1B12"
          strokeWidth="1.2"
        />
      ))}

      {/* Center Circle & Diagonal Foul Lines */}
      <circle cx="160" cy="160" r="35" fill="none" stroke="#2B1B12" strokeWidth="1.5" />
      <line x1="56" y1="56" x2="128" y2="128" stroke="#2B1B12" strokeOpacity="0.45" strokeWidth="1.2" />
      <line x1="264" y1="56" x2="192" y2="128" stroke="#2B1B12" strokeOpacity="0.45" strokeWidth="1.2" />
      <line x1="56" y1="264" x2="128" y2="192" stroke="#2B1B12" strokeOpacity="0.45" strokeWidth="1.2" />
      <line x1="264" y1="264" x2="192" y2="192" stroke="#2B1B12" strokeOpacity="0.45" strokeWidth="1.2" />

      {/* Center Rack */}
      <g>
        <circle cx="160" cy="160" r="7.5" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1" />
        {[0, 60, 120, 180, 240, 300].map((deg, idx) => {
          const rad = ((deg + 30) * Math.PI) / 180;
          const cx = 160 + Math.cos(rad) * 15.5;
          const cy = 160 + Math.sin(rad) * 15.5;
          const isWhite = idx % 2 === 0;
          return (
            <circle
              key={`inner-${deg}`}
              cx={cx}
              cy={cy}
              r="7.2"
              fill={isWhite ? '#F6ECE0' : '#262220'}
              stroke={isWhite ? '#9C835C' : '#090807'}
              strokeWidth="1"
            />
          );
        })}
        {[0, 60, 120, 180, 240, 300].map((deg) => {
          const vr = ((deg + 30) * Math.PI) / 180;
          const er = (deg * Math.PI) / 180;
          return (
            <React.Fragment key={`outer-${deg}`}>
              <circle
                cx={160 + Math.cos(vr) * 31}
                cy={160 + Math.sin(vr) * 31}
                r="7.2"
                fill="#F6ECE0"
                stroke="#9C835C"
                strokeWidth="1"
              />
              <circle
                cx={160 + Math.cos(er) * 26.8}
                cy={160 + Math.sin(er) * 26.8}
                r="7.2"
                fill="#262220"
                stroke="#090807"
                strokeWidth="1"
              />
            </React.Fragment>
          );
        })}
      </g>

      {/* Striker */}
      <g>
        <circle cx="160" cy="252" r="10.5" fill="#F8EFE1" stroke="#92400E" strokeWidth="1.5" />
        <circle cx="160" cy="252" r="6.6" fill="none" stroke="#B45309" strokeWidth="1.4" />
        <circle cx="160" cy="252" r="3.1" fill="#0F766E" />
      </g>
    </svg>
  </div>
);

export const Dashboard: React.FC<DashboardProps> = ({
  onSelectBot,
  onSelectMultiplayer,
  onOpenRules,
  onOpenSettings,
}) => {
  return (
    <div className="min-h-dvh flex flex-col bg-[radial-gradient(ellipse_at_top,_#261810_0%,_#140E0A_60%)] text-[#F8EFE2]">
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-4">
        <span className="text-base font-bold tracking-tight text-[#F8EFE2] whitespace-nowrap">
          Classic Carrom
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenRules}
            aria-label="Game rules"
            className="min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-sm font-medium text-[#D8C3A4] hover:text-white hover:bg-white/6 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            <span>Rules</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#D8C3A4] hover:text-white hover:bg-white/6 transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>
          <FullscreenButton />
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-5 py-6 flex flex-col lg:grid lg:grid-cols-12 lg:items-center lg:gap-12 justify-center gap-8">
        <div className="lg:col-span-6 flex flex-col items-center">
          <CarromEmblemBoard />
        </div>

        <div className="lg:col-span-6 w-full max-w-md mx-auto space-y-7">
          <div className="text-center lg:text-left space-y-2.5">
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#FAF3E8] text-balance leading-[1.1]">
              Classic Carrom
            </h1>
            <p className="text-sm sm:text-base text-[#C6B193] leading-relaxed">
              Authentic wooden board · Realistic striker physics · Play solo or up to 4 players online
            </p>
          </div>

          {/* Strictly TWO Dashboard Options: VS BOT and MULTIPLAYER */}
          <div className="space-y-3.5">
            <button
              type="button"
              onClick={onSelectBot}
              className="group w-full min-h-[82px] px-5 py-4 rounded-2xl bg-gradient-to-b from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 active:scale-[0.99] text-[#1A0F09] transition-all shadow-[0_14px_34px_rgba(217,119,6,0.28)] flex items-center justify-between gap-4 text-left"
            >
              <div className="flex items-center gap-4">
                <span className="w-12 h-12 rounded-xl bg-[#1A0F09]/12 flex items-center justify-center shrink-0">
                  <Bot className="w-6 h-6" />
                </span>
                <div>
                  <span className="block text-lg font-bold tracking-tight">VS BOT</span>
                  <span className="block text-xs font-medium text-[#3A2212]">
                    Standard 1v1 match against AI
                  </span>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 opacity-60 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>

            <button
              type="button"
              onClick={onSelectMultiplayer}
              className="group w-full min-h-[82px] px-5 py-4 rounded-2xl bg-[#241811] hover:bg-[#2E1F16] active:scale-[0.99] border border-[#EBD3AE]/16 text-[#F8EFE2] transition-all shadow-[0_10px_28px_rgba(0,0,0,0.35)] flex items-center justify-between gap-4 text-left"
            >
              <div className="flex items-center gap-4">
                <span className="w-12 h-12 rounded-xl bg-amber-500/14 text-amber-400 flex items-center justify-center shrink-0">
                  <Users className="w-6 h-6" />
                </span>
                <div>
                  <span className="block text-lg font-bold tracking-tight">MULTIPLAYER</span>
                  <span className="block text-xs text-[#B69F80]">
                    2, 3, or 4 players · 1 player per side
                  </span>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-[#B69F80] group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-5xl mx-auto px-5 pb-4 pt-2 text-center">
        <p className="text-xs tracking-wide text-[#9C8568]">
          Developed by <span className="font-semibold text-[#D6C2A3]">PRAKALP STUDIOS</span>
        </p>
      </footer>
    </div>
  );
};
