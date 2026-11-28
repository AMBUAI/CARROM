import React, { useState } from 'react';
import { ArrowLeft, Check, Copy, Share2, Users } from 'lucide-react';
import { getSeatLabel, getSeatsForCount } from '../../shared/carromTypes.ts';
import type { PlayerCount, SeatSide } from '../../shared/carromTypes.ts';
import type { ConnectionStatus } from '../hooks/useMultiplayerSocket.ts';
import type { RoomPublicState } from '../../shared/multiplayerTypes.ts';

interface MultiplayerLobbyProps {
  connectionStatus: ConnectionStatus;
  roomState: RoomPublicState | null;
  errorMessage: string | null;
  onCreateRoom: (playerCount: PlayerCount) => void;
  onJoinRoom: (code: string) => void;
  onSetReady: (ready: boolean) => void;
  onLeave: () => void;
  onClearError: () => void;
}

const PLAYER_OPTIONS: {
  count: PlayerCount;
  title: string;
  subtitle: string;
}[] = [
  {
    count: 2,
    title: '2 Players',
    subtitle: '1v1 Classic · South vs North',
  },
  {
    count: 3,
    title: '3 Players',
    subtitle: 'Points Match · 3 Sides',
  },
  {
    count: 4,
    title: '4 Players',
    subtitle: '2v2 Doubles · All 4 Sides',
  },
];

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  connectionStatus,
  roomState,
  errorMessage,
  onCreateRoom,
  onJoinRoom,
  onSetReady,
  onLeave,
  onClearError,
}) => {
  const [step, setStep] = useState<'choose' | 'host_config' | 'join'>('choose');
  const [selectedCount, setSelectedCount] = useState<PlayerCount>(2);
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    if (!roomState) return;
    try {
      await navigator.clipboard.writeText(roomState.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleShareCode = async () => {
    if (!roomState) return;
    const shareText = `Join my ${roomState.playerCount}-player Classic Carrom match. Room Code: ${roomState.roomCode}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Classic Carrom',
          text: shareText,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyCode();
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length !== 6) return;
    onJoinRoom(cleaned);
  };

  const mySlot = roomState
    ? roomState.players.find((p) => p.seat === roomState.mySeat) ?? null
    : null;

  const allSeatsJoined = roomState
    ? roomState.players.length === roomState.playerCount
    : false;

  const seatList: SeatSide[] = roomState ? getSeatsForCount(roomState.playerCount) : [];

  return (
    <div className="min-h-dvh flex flex-col bg-[radial-gradient(ellipse_at_top,_#261810_0%,_#140E0A_60%)] text-[#F8EFE2]">
      <header className="w-full max-w-2xl mx-auto px-4 pt-4 pb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={onLeave}
          className="min-h-[44px] px-3 -ml-2 rounded-xl flex items-center gap-2 text-sm font-medium text-[#D4BE9E] hover:text-white hover:bg-white/6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Dashboard</span>
        </button>
        <span className="text-sm font-medium text-[#B69F80]">Online Multiplayer</span>
      </header>

      <main className="flex-1 w-full max-w-md mx-auto px-5 py-6 flex flex-col justify-center">
        {!roomState ? (
          <div className="rounded-2xl bg-[#22160F]/95 border border-[#EBD3AE]/14 p-6 space-y-6 shadow-2xl">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold text-[#F8EFE2]">Play Online</h1>
              <p className="text-sm text-[#B69F80]">
                One player per board side · 2, 3, or 4 players.
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="px-4 py-3 rounded-xl bg-red-950/60 border border-red-500/40 text-sm text-red-200"
              >
                {errorMessage}
              </div>
            )}

            {step === 'choose' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    onClearError();
                    setStep('host_config');
                  }}
                  className="w-full min-h-[66px] px-5 py-3.5 rounded-xl bg-gradient-to-b from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-[#190F09] font-bold text-base transition-all flex items-center justify-between shadow-lg"
                >
                  <span>HOST</span>
                  <span className="text-xs font-semibold text-[#3A2212]">Choose 2, 3, or 4 players</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClearError();
                    setStep('join');
                  }}
                  className="w-full min-h-[66px] px-5 py-3.5 rounded-xl bg-[#2C1D14] hover:bg-[#38251A] border border-[#EBD3AE]/15 text-[#F8EFE2] font-bold text-base transition-colors flex items-center justify-between"
                >
                  <span>JOIN</span>
                  <span className="text-xs font-medium text-[#B69F80]">Enter 6-char room code</span>
                </button>
              </div>
            )}

            {step === 'host_config' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#D6C2A3]">
                    Select Table Size (1 player per side)
                  </div>
                  <div className="space-y-2.5">
                    {PLAYER_OPTIONS.map((opt) => {
                      const active = selectedCount === opt.count;
                      return (
                        <button
                          key={opt.count}
                          type="button"
                          onClick={() => setSelectedCount(opt.count)}
                          className={`w-full min-h-[60px] px-4 py-3 rounded-xl border text-left transition-all flex items-center justify-between ${
                            active
                              ? 'bg-[#362317] border-amber-500 shadow-[0_0_0_1px_rgba(245,158,11,0.35)]'
                              : 'bg-[#19100B] border-[#EBD3AE]/12 hover:bg-[#261912]'
                          }`}
                        >
                          <div>
                            <div className="text-sm font-bold text-[#F8EFE2]">{opt.title}</div>
                            <div className="text-xs text-[#B69F80]">{opt.subtitle}</div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                              active ? 'border-amber-400 bg-amber-400' : 'border-[#735D44]'
                            }`}
                          >
                            {active && <span className="w-2 h-2 rounded-full bg-[#190F09]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClearError();
                      setStep('choose');
                    }}
                    className="min-h-[48px] px-4 rounded-xl bg-[#2C1D14] hover:bg-[#38251A] text-sm font-medium text-[#D4BE9E] transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={connectionStatus === 'CONNECTING'}
                    onClick={() => {
                      onClearError();
                      onCreateRoom(selectedCount);
                    }}
                    className="flex-1 min-h-[48px] rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-[#190F09] font-bold text-sm transition-colors"
                  >
                    {connectionStatus === 'CONNECTING'
                      ? 'Creating Room...'
                      : `Create ${selectedCount}-Player Room`}
                  </button>
                </div>
              </div>
            )}

            {step === 'join' && (
              <form onSubmit={handleJoinSubmit} className="space-y-4">
                <div className="space-y-2">
                  <label
                    htmlFor="room-code-input"
                    className="block text-sm font-medium text-[#DFCEB5]"
                  >
                    Room Code
                  </label>
                  <input
                    id="room-code-input"
                    type="text"
                    inputMode="text"
                    autoCapitalize="characters"
                    autoComplete="off"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => {
                      onClearError();
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                    }}
                    placeholder="ABC123"
                    className="w-full min-h-[54px] px-4 rounded-xl bg-[#160F0A] border border-[#EBD3AE]/20 focus:border-amber-500 focus:outline-none text-center text-2xl font-mono-code tracking-[0.28em] text-[#F8EFE2] placeholder:text-[#6B5842]"
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onClearError();
                      setStep('choose');
                    }}
                    className="min-h-[48px] px-4 rounded-xl bg-[#2C1D14] hover:bg-[#38251A] text-sm font-medium text-[#D4BE9E] transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={joinCode.trim().length !== 6 || connectionStatus === 'CONNECTING'}
                    className="flex-1 min-h-[48px] rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-[#190F09] font-bold text-sm transition-colors"
                  >
                    {connectionStatus === 'CONNECTING' ? 'Joining...' : 'Join Room'}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#22160F]/95 border border-[#EBD3AE]/14 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold text-[#F8EFE2]">
                  {roomState.playerCount}-Player Room
                </h1>
                <p className="text-xs text-[#B69F80]">
                  Your side: {getSeatLabel(roomState.mySeat)}
                  {roomState.playerCount !== 3
                    ? ` · ${roomState.myColor === 'white' ? 'White' : 'Black'}`
                    : ' · Free-for-All'}
                </p>
              </div>
              <Users className="w-5 h-5 text-amber-400" />
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="px-4 py-3 rounded-xl bg-red-950/60 border border-red-500/40 text-sm text-red-200"
              >
                {errorMessage}
              </div>
            )}

            {/* 6-Character Room Code Card */}
            <div className="rounded-xl bg-[#160F0A] border border-[#EBD3AE]/15 p-4 text-center space-y-3">
              <div className="text-xs text-[#B69F80]">Share this room code with players</div>
              <div className="text-3xl font-bold font-mono-code tracking-[0.26em] text-amber-400">
                {roomState.roomCode}
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="min-h-[44px] px-4 rounded-xl bg-[#2C1D14] hover:bg-[#38251A] border border-[#EBD3AE]/15 text-xs font-semibold text-[#F8EFE2] flex items-center gap-1.5 transition-colors"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareCode}
                  className="min-h-[44px] px-4 rounded-xl bg-[#2C1D14] hover:bg-[#38251A] border border-[#EBD3AE]/15 text-xs font-semibold text-[#F8EFE2] flex items-center gap-1.5 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>
              </div>
            </div>

            {/* Seated Players (1 Side = 1 Player) */}
            <div className="space-y-2">
              {seatList.map((seat) => {
                const slot = roomState.players.find((p) => p.seat === seat);
                const isMe = seat === roomState.mySeat;
                const roleLabel =
                  roomState.playerCount === 3
                    ? getSeatLabel(seat)
                    : `${getSeatLabel(seat)} · ${slot?.color === 'white' || seat === 'south' || seat === 'north' ? 'White' : 'Black'}`;

                return (
                  <div
                    key={seat}
                    className={`px-4 py-3 rounded-xl border flex items-center justify-between ${
                      isMe
                        ? 'bg-[#332116] border-amber-500/45'
                        : 'bg-[#281A12] border-[#EBD3AE]/10'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {roomState.playerCount !== 3 ? (
                        <span
                          className={`w-4 h-4 rounded-full border ${
                            seat === 'south' || seat === 'north'
                              ? 'bg-[#F5EAD4] border-[#9C835C]'
                              : 'bg-[#262220] border-[#090807]'
                          }`}
                        />
                      ) : (
                        <span className="w-3.5 h-3.5 rounded-full bg-amber-500/70" />
                      )}
                      <span className="text-sm font-medium text-[#F8EFE2]">
                        {isMe ? `You (${roleLabel})` : slot ? `Player (${roleLabel})` : `Open Seat (${roleLabel})`}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        !slot
                          ? 'text-[#7E684E]'
                          : slot.ready
                          ? 'text-emerald-400'
                          : 'text-[#B69F80]'
                      }`}
                    >
                      {!slot ? 'Waiting...' : slot.ready ? 'Ready' : 'Not ready'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={!allSeatsJoined}
                onClick={() => onSetReady(!mySlot?.ready)}
                className={`w-full min-h-[50px] rounded-xl font-bold text-sm transition-colors disabled:opacity-45 ${
                  mySlot?.ready
                    ? 'bg-[#2C1D14] hover:bg-[#38251A] border border-emerald-500/45 text-emerald-300'
                    : 'bg-amber-600 hover:bg-amber-500 text-[#190F09]'
                }`}
              >
                {!allSeatsJoined
                  ? `Waiting for players (${roomState.players.length}/${roomState.playerCount})`
                  : mySlot?.ready
                  ? 'Ready confirmed (tap to cancel)'
                  : 'Ready to Play'}
              </button>
              <button
                type="button"
                onClick={onLeave}
                className="w-full min-h-[44px] rounded-xl text-xs font-medium text-[#B69F80] hover:text-white transition-colors"
              >
                Leave Room
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
