import React from 'react';
import { getSeatLabel } from '../../shared/carromTypes.ts';
import type { PlayerColor, PlayerCount, SeatSide } from '../../shared/carromTypes.ts';

interface PlayerHudProps {
  label: string;
  color: PlayerColor;
  remainingCount: number;
  score?: number;
  playerCount?: PlayerCount;
  isActive: boolean;
  isSimulating: boolean;
  queenState: 'on_board' | 'pending_cover' | 'covered';
  queenHolder: PlayerColor | null;
  queenHolderSeat?: SeatSide | null;
  mySeat?: SeatSide;
  disconnected?: boolean;
}

export const PlayerHud: React.FC<PlayerHudProps> = ({
  label,
  color,
  remainingCount,
  score,
  playerCount = 2,
  isActive,
  isSimulating,
  queenState,
  queenHolder,
  queenHolderSeat,
  mySeat,
  disconnected = false,
}) => {
  const isThreePlayer = playerCount === 3;
  const pocketedCount = 9 - remainingCount;
  const ownsQueen = isThreePlayer
    ? queenState === 'covered' && queenHolderSeat === mySeat
    : queenHolder === color && queenState === 'covered';
  const pendingQueen = isThreePlayer
    ? queenState === 'pending_cover' && queenHolderSeat === mySeat
    : queenHolder === color && queenState === 'pending_cover';

  return (
    <div
      className={`w-full max-w-[520px] mx-auto px-4 py-2.5 rounded-xl border transition-all duration-150 flex items-center justify-between gap-3 ${
        isActive
          ? 'bg-[#2C1D13] border-amber-500/70 shadow-[0_0_24px_rgba(245,158,11,0.12)]'
          : 'bg-[#1D130D]/90 border-[#EBD3AE]/10 opacity-85'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {!isThreePlayer ? (
          <span
            aria-hidden="true"
            className={`w-7 h-7 rounded-full shrink-0 border-2 shadow-inner ${
              color === 'white'
                ? 'bg-gradient-to-br from-[#FFFDF7] to-[#D4BD94] border-[#8C7046]'
                : 'bg-gradient-to-br from-[#44403C] to-[#110F0E] border-[#090807]'
            }`}
          />
        ) : (
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-full shrink-0 bg-gradient-to-br from-amber-400 to-amber-700 border border-amber-300/40 flex items-center justify-center text-[11px] font-bold text-[#190F09]"
          >
            {mySeat ? getSeatLabel(mySeat)[0] : 'P'}
          </span>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8EFE2]">
            <span className="truncate">{label}</span>
            <span className="text-[#9E8769]" aria-hidden="true">·</span>
            <span className="text-xs font-medium text-[#D6C2A3] capitalize shrink-0">
              {isThreePlayer ? 'Free-for-All' : playerCount === 4 ? `Team ${color}` : color}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#B69F80]">
            {disconnected ? (
              <span className="text-red-400 font-medium">Disconnected</span>
            ) : isActive ? (
              <span className="text-amber-400 font-medium">
                {pendingQueen
                  ? 'Cover Queen now'
                  : isSimulating
                  ? 'Shot in play'
                  : 'Your turn'}
              </span>
            ) : (
              <span>Waiting</span>
            )}
            {ownsQueen && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-400 font-medium">Queen covered</span>
              </>
            )}
            {pendingQueen && !isActive && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-400 font-medium">Queen pending</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="text-right shrink-0">
        {isThreePlayer ? (
          <>
            <div className="text-base font-bold text-[#F8EFE2] tabular-nums leading-tight">
              {score ?? 0} <span className="text-xs font-medium text-[#9E8769]">pts</span>
            </div>
            <div className="text-[11px] text-[#9E8769] tabular-nums">
              {remainingCount} coins left
            </div>
          </>
        ) : (
          <>
            <div className="text-base font-bold text-[#F8EFE2] tabular-nums leading-tight">
              {pocketedCount}
              <span className="text-xs font-medium text-[#9E8769]">/9</span>
            </div>
            <div className="text-[11px] text-[#9E8769] tabular-nums">
              {remainingCount} left
            </div>
          </>
        )}
      </div>
    </div>
  );
};
