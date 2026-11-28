import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Settings, Trophy } from 'lucide-react';
import { FullscreenButton } from './FullscreenButton.tsx';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  FIXED_DT,
  MAX_SHOT_SPEED,
  MAX_SIMULATION_TICKS,
  getSeatBaselineCoords,
  getSeatLabel,
  getSeatRotationSteps,
} from '../../shared/carromTypes.ts';
import type {
  BoardPiece,
  CarromGameState,
  GameMode,
  GameSettings,
  PlayerColor,
  PocketEvent,
  SeatSide,
} from '../../shared/carromTypes.ts';
import {
  clonePieces,
  findNearestValidSeatStrikerPos,
  isSeatStrikerPlacementValid,
  stepPhysics,
} from '../../shared/carromPhysics.ts';
import { createInitialGameState, getRemainingCounts, resolveTurn } from '../../shared/carromRules.ts';
import { chooseBotShot } from '../../shared/carromBot.ts';
import type {
  ClientToServerMessage,
  CompactPieceSnapshot,
  RoomPublicState,
} from '../../shared/multiplayerTypes.ts';
import type { ConnectionStatus } from '../hooks/useMultiplayerSocket.ts';
import { soundManager } from '../utils/sound.ts';
import {
  CarromBoardCanvas,
  type AimPreviewState,
  type PocketRipple,
} from './CarromBoardCanvas.tsx';
import { PlayerHud } from './PlayerHud.tsx';

interface GameViewProps {
  mode: GameMode;
  settings: GameSettings;
  roomState: RoomPublicState | null;
  connectionStatus: ConnectionStatus;
  onSendMultiplayer: (msg: ClientToServerMessage) => void;
  onExitToDashboard: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  registerMultiplayerHandlers: (handlers: {
    onShotStarted: (msg: {
      shotId: string;
      seat: SeatSide;
      strikerPos: number;
      vx: number;
      vy: number;
    }) => void;
    onSimSnapshot: (pieces: CompactPieceSnapshot[]) => void;
    onTurnResolved: (state: RoomPublicState) => void;
    onOpponentStrikerMoved: (seat: SeatSide, strikerPos: number) => void;
    onOpponentAimPreview: (seat: SeatSide, aim: AimPreviewState | null) => void;
  }) => void;
}

function makeShotId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `shot-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const GameView: React.FC<GameViewProps> = ({
  mode,
  settings,
  roomState,
  connectionStatus,
  onSendMultiplayer,
  onExitToDashboard,
  onOpenRules,
  onOpenSettings,
  registerMultiplayerHandlers,
}) => {
  const [botGame, setBotGame] = useState<CarromGameState>(() => createInitialGameState(2));
  const [renderedPieces, setRenderedPieces] = useState<BoardPiece[]>(() => botGame.pieces);
  const [opponentAim, setOpponentAim] = useState<AimPreviewState | null>(null);
  const [pocketRipples, setPocketRipples] = useState<PocketRipple[]>([]);
  const [shotPendingAck, setShotPendingAck] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [disconnectCountdownSec, setDisconnectCountdownSec] = useState<number | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const botGameRef = useRef(botGame);
  botGameRef.current = botGame;

  const simRafRef = useRef<number | null>(null);
  const simPiecesRef = useRef<BoardPiece[]>([]);
  const simPocketsRef = useRef<PocketEvent[]>([]);
  const simTicksRef = useRef<number>(0);
  const botTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lastMoveEmitRef = useRef<number>(0);
  const victoryAudioPlayedRef = useRef<boolean>(false);

  const activeGame: CarromGameState = mode === 'multiplayer' && roomState ? roomState.game : botGame;
  const perspectiveSeat: SeatSide =
    mode === 'multiplayer' && roomState ? roomState.mySeat : 'south';
  const perspectiveColor: PlayerColor =
    mode === 'multiplayer' && roomState ? roomState.myColor : 'white';
  const opponentColor: PlayerColor = perspectiveColor === 'white' ? 'black' : 'white';
  const playerCount = activeGame.playerCount;

  const didLocalWin =
    activeGame.phase === 'GAME_OVER' &&
    (playerCount === 3
      ? activeGame.winnerSeat === perspectiveSeat
      : activeGame.winner === perspectiveColor);

  const stopSimulationLoop = useCallback(() => {
    if (simRafRef.current !== null) {
      cancelAnimationFrame(simRafRef.current);
      simRafRef.current = null;
    }
  }, []);

  const clearBotTimers = useCallback(() => {
    for (const t of botTimersRef.current) clearTimeout(t);
    botTimersRef.current = [];
  }, []);

  useEffect(() => {
    if (activeGame.phase !== 'SIMULATING') {
      stopSimulationLoop();
      setRenderedPieces(clonePieces(activeGame.pieces));
      setOpponentAim(null);
      setShotPendingAck(false);
    }
    if (activeGame.phase === 'GAME_OVER' && (activeGame.winner || activeGame.winnerSeat) && !victoryAudioPlayedRef.current) {
      victoryAudioPlayedRef.current = true;
      soundManager.playVictory(settingsRef.current, didLocalWin);
    } else if (activeGame.phase !== 'GAME_OVER') {
      victoryAudioPlayedRef.current = false;
    }
  }, [activeGame, didLocalWin, stopSimulationLoop]);

  // Countdown ticker for any disconnected opponent
  useEffect(() => {
    const deadlines = roomState ? Object.values(roomState.disconnectDeadlines) : [];
    const earliest = deadlines.length > 0 ? Math.min(...deadlines) : null;
    if (!earliest) {
      setDisconnectCountdownSec(null);
      return;
    }
    const update = () => {
      const remaining = Math.max(0, Math.ceil((earliest - Date.now()) / 1000));
      setDisconnectCountdownSec(remaining);
    };
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [roomState]);

  const emitPocketFeedback = useCallback(
    (events: readonly PocketEvent[], pieces: readonly BoardPiece[]) => {
      if (events.length === 0) return;
      const now = performance.now();
      const newRipples: PocketRipple[] = [];
      for (const ev of events) {
        const piece = pieces.find((p) => p.id === ev.pieceId);
        const isFoul = ev.kind === 'striker';
        const isQueen = ev.kind === 'queen';
        soundManager.playPocket(settingsRef.current, isQueen, isFoul);
        if (piece) {
          newRipples.push({
            x: piece.x,
            y: piece.y,
            color: isFoul ? '#EF4444' : isQueen ? '#F87171' : '#F59E0B',
            startedAt: now,
          });
        }
      }
      setPocketRipples((prev) => [...prev.filter((r) => now - r.startedAt < 300), ...newRipples]);
    },
    []
  );

  const runSimulationAnimation = useCallback(
    (
      initialPieces: readonly BoardPiece[],
      shooterSeat: SeatSide,
      strikerPos: number,
      vx: number,
      vy: number,
      onCompleteLocal?: (finalPieces: BoardPiece[], pockets: PocketEvent[]) => void
    ) => {
      stopSimulationLoop();
      const pieces = clonePieces(initialPieces);
      const striker = pieces.find((p) => p.kind === 'striker');
      const coords = getSeatBaselineCoords(shooterSeat, strikerPos);
      if (striker) {
        striker.pocketed = false;
        striker.x = coords.x;
        striker.y = coords.y;
        striker.vx = vx;
        striker.vy = vy;
      }

      simPiecesRef.current = pieces;
      simPocketsRef.current = [];
      simTicksRef.current = 0;

      const speed = Math.hypot(vx, vy);
      soundManager.playStrike(settingsRef.current, Math.min(1, speed / MAX_SHOT_SPEED));

      let lastTime = performance.now();
      let accumulator = 0;

      const tick = (now: number) => {
        const frameDt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        accumulator += frameDt;

        let settled = false;
        while (accumulator >= FIXED_DT) {
          const res = stepPhysics(simPiecesRef.current, FIXED_DT, simPocketsRef.current.length);
          accumulator -= FIXED_DT;
          simTicksRef.current += 1;

          if (res.collisions.length > 0) {
            const topCol = res.collisions[0];
            soundManager.playCollision(settingsRef.current, topCol.type, topCol.intensity);
          }

          if (res.newPockets.length > 0) {
            simPocketsRef.current.push(...res.newPockets);
            emitPocketFeedback(res.newPockets, simPiecesRef.current);
          }

          if (res.settled || simTicksRef.current >= MAX_SIMULATION_TICKS) {
            settled = true;
            break;
          }
        }

        setRenderedPieces(clonePieces(simPiecesRef.current));

        if (settled) {
          simRafRef.current = null;
          for (const p of simPiecesRef.current) {
            p.vx = 0;
            p.vy = 0;
          }
          onCompleteLocal?.(clonePieces(simPiecesRef.current), [...simPocketsRef.current]);
          return;
        }

        simRafRef.current = requestAnimationFrame(tick);
      };

      simRafRef.current = requestAnimationFrame(tick);
    },
    [emitPocketFeedback, stopSimulationLoop]
  );

  useEffect(() => {
    if (mode !== 'multiplayer') return;
    registerMultiplayerHandlers({
      onOpponentStrikerMoved: (seat, pos) => {
        const coords = getSeatBaselineCoords(seat, pos);
        setRenderedPieces((prev) =>
          prev.map((p) => (p.kind === 'striker' ? { ...p, x: coords.x, y: coords.y } : p))
        );
      },
      onOpponentAimPreview: (_seat, aim) => {
        setOpponentAim(aim);
      },
      onShotStarted: (msg) => {
        setOpponentAim(null);
        setShotPendingAck(false);
        const basePieces = roomState?.game.pieces ?? simPiecesRef.current;
        runSimulationAnimation(basePieces, msg.seat, msg.strikerPos, msg.vx, msg.vy);
      },
      onSimSnapshot: (snapshots) => {
        if (simPiecesRef.current.length === 0) return;
        const map = new Map(snapshots.map((s) => [s.id, s]));
        for (const p of simPiecesRef.current) {
          const snap = map.get(p.id);
          if (!snap) continue;
          p.x = snap.x;
          p.y = snap.y;
          p.vx = snap.vx;
          p.vy = snap.vy;
          p.pocketed = snap.pocketed;
        }
      },
      onTurnResolved: (nextRoomState) => {
        stopSimulationLoop();
        setRenderedPieces(clonePieces(nextRoomState.game.pieces));
        setOpponentAim(null);
        setShotPendingAck(false);
      },
    });
  }, [
    mode,
    registerMultiplayerHandlers,
    roomState?.game.pieces,
    runSimulationAnimation,
    stopSimulationLoop,
  ]);

  // Average Bot turn orchestration (VS BOT mode only)
  useEffect(() => {
    if (mode !== 'bot') return;
    clearBotTimers();

    if (botGame.phase !== 'AIMING' || botGame.currentSeat !== 'north') {
      return;
    }

    const thinkTimer = setTimeout(() => {
      const current = botGameRef.current;
      if (current.phase !== 'AIMING' || current.currentSeat !== 'north') return;

      const decision = chooseBotShot(current, 'black');
      const coords = getSeatBaselineCoords('north', decision.strikerX);

      setBotGame((prev) => ({
        ...prev,
        strikerPos: decision.strikerX,
        strikerX: coords.x,
        strikerY: coords.y,
        pieces: prev.pieces.map((p) =>
          p.kind === 'striker' ? { ...p, x: coords.x, y: coords.y } : p
        ),
      }));

      const angle = Math.atan2(decision.vy, decision.vx);
      const speed = Math.hypot(decision.vx, decision.vy);
      const power = Math.max(0.15, Math.min(1, speed / MAX_SHOT_SPEED));

      const aimTimer = setTimeout(() => {
        setOpponentAim({ strikerPos: decision.strikerX, angle, power });

        const shootTimer = setTimeout(() => {
          setOpponentAim(null);
          const latest = botGameRef.current;
          if (latest.phase !== 'AIMING' || latest.currentSeat !== 'north') return;

          setBotGame((prev) => ({ ...prev, phase: 'SIMULATING' }));
          runSimulationAnimation(
            latest.pieces,
            'north',
            decision.strikerX,
            decision.vx,
            decision.vy,
            (finalPieces, pockets) => {
              setBotGame((prev) => resolveTurn(prev, finalPieces, pockets));
            }
          );
        }, 320);
        botTimersRef.current.push(shootTimer);
      }, 260);
      botTimersRef.current.push(aimTimer);
    }, 680);

    botTimersRef.current.push(thinkTimer);
    return clearBotTimers;
  }, [botGame.phase, botGame.currentSeat, botGame.turnNumber, clearBotTimers, mode, runSimulationAnimation]);

  useEffect(() => {
    return () => {
      stopSimulationLoop();
      clearBotTimers();
    };
  }, [clearBotTimers, stopSimulationLoop]);

  const canInteract =
    activeGame.phase === 'AIMING' &&
    activeGame.currentSeat === perspectiveSeat &&
    !shotPendingAck &&
    (mode === 'bot' || roomState?.status === 'PLAYING');

  const handleMoveStriker = useCallback(
    (newPos: number) => {
      if (!canInteract) return;
      if (!isSeatStrikerPlacementValid(activeGame.pieces, perspectiveSeat, newPos)) return;
      const coords = getSeatBaselineCoords(perspectiveSeat, newPos);

      if (mode === 'bot') {
        setBotGame((prev) => ({
          ...prev,
          strikerPos: newPos,
          strikerX: coords.x,
          strikerY: coords.y,
          pieces: prev.pieces.map((p) =>
            p.kind === 'striker' ? { ...p, x: coords.x, y: coords.y } : p
          ),
        }));
      } else {
        setRenderedPieces((prev) =>
          prev.map((p) => (p.kind === 'striker' ? { ...p, x: coords.x, y: coords.y } : p))
        );
        if (roomState) {
          roomState.game.strikerPos = newPos;
          roomState.game.strikerX = coords.x;
          roomState.game.strikerY = coords.y;
        }
        const now = performance.now();
        if (now - lastMoveEmitRef.current > 40) {
          lastMoveEmitRef.current = now;
          onSendMultiplayer({ type: 'game:move_striker', strikerPos: newPos });
        }
      }
    },
    [activeGame.pieces, canInteract, mode, onSendMultiplayer, perspectiveSeat, roomState]
  );

  const handleAimChange = useCallback(
    (aim: AimPreviewState | null) => {
      if (mode === 'multiplayer' && canInteract) {
        onSendMultiplayer({ type: 'game:aim_preview', aim });
      }
    },
    [canInteract, mode, onSendMultiplayer]
  );

  const handleShoot = useCallback(
    (strikerPos: number, vx: number, vy: number) => {
      if (!canInteract) return;
      soundManager.unlock();

      if (mode === 'bot') {
        const snapshot = botGameRef.current;
        setBotGame((prev) => ({ ...prev, phase: 'SIMULATING', strikerPos }));
        runSimulationAnimation(
          snapshot.pieces,
          'south',
          strikerPos,
          vx,
          vy,
          (finalPieces, pockets) => {
            setBotGame((prev) => resolveTurn(prev, finalPieces, pockets));
          }
        );
      } else {
        setShotPendingAck(true);
        onSendMultiplayer({
          type: 'game:shoot',
          shotId: makeShotId(),
          strikerPos,
          vx,
          vy,
        });
      }
    },
    [canInteract, mode, onSendMultiplayer, runSimulationAnimation]
  );

  // Align slider direction with player's rotated board view
  const rotSteps = getSeatRotationSteps(perspectiveSeat);
  const invertSlider = rotSteps === 1 || rotSteps === 2;

  const currentStrikerPiece = renderedPieces.find((p) => p.kind === 'striker');
  const currentStrikerPos = currentStrikerPiece
    ? perspectiveSeat === 'south' || perspectiveSeat === 'north'
      ? currentStrikerPiece.x
      : currentStrikerPiece.y
    : activeGame.strikerPos;

  const sliderValue = invertSlider
    ? BASELINE_MAX_X - (currentStrikerPos - BASELINE_MIN_X)
    : currentStrikerPos;

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = Number(e.target.value);
    const targetPos = invertSlider ? BASELINE_MAX_X - (rawVal - BASELINE_MIN_X) : rawVal;

    if (isSeatStrikerPlacementValid(renderedPieces, perspectiveSeat, targetPos)) {
      handleMoveStriker(targetPos);
    } else {
      const nearest = findNearestValidSeatStrikerPos(renderedPieces, perspectiveSeat, targetPos);
      if (isSeatStrikerPlacementValid(renderedPieces, perspectiveSeat, nearest)) {
        handleMoveStriker(nearest);
      }
    }
  };

  const counts = getRemainingCounts(renderedPieces);
  const totalCoinsLeft = counts.white + counts.black;
  const myRemaining =
    playerCount === 3
      ? totalCoinsLeft
      : perspectiveColor === 'white'
      ? counts.white
      : counts.black;
  const oppRemaining = opponentColor === 'white' ? counts.white : counts.black;

  const myRematchRequested =
    mode === 'multiplayer' && roomState
      ? Boolean(roomState.players.find((p) => p.seat === roomState.mySeat)?.rematchRequested)
      : false;

  const rematchAcceptedCount =
    mode === 'multiplayer' && roomState
      ? roomState.players.filter((p) => p.rematchRequested).length
      : 0;

  const handlePlayAgain = () => {
    if (mode === 'bot') {
      stopSimulationLoop();
      clearBotTimers();
      const fresh = createInitialGameState(2);
      setBotGame(fresh);
      setRenderedPieces(fresh.pieces);
      setOpponentAim(null);
      setPocketRipples([]);
    } else {
      onSendMultiplayer({ type: 'game:rematch_vote', accept: true });
    }
  };

  const handleDeclineOrExit = () => {
    if (mode === 'multiplayer' && activeGame.phase === 'GAME_OVER') {
      onSendMultiplayer({ type: 'game:rematch_vote', accept: false });
    }
    onExitToDashboard();
  };

  const oppSlotDisconnected =
    mode === 'multiplayer' && roomState
      ? roomState.players.some((p) => p.seat !== roomState.mySeat && !p.connected)
      : false;

  const statusText = (() => {
    if (connectionStatus === 'RECONNECTING') {
      return 'Reconnecting to match...';
    }
    if (disconnectCountdownSec !== null) {
      return `Player disconnected · Auto-forfeit in ${disconnectCountdownSec}s`;
    }
    if (activeGame.lastOutcome?.statusMessage) {
      return activeGame.lastOutcome.statusMessage;
    }
    return canInteract
      ? 'Slide striker along baseline, pull back to aim & shoot'
      : mode === 'bot'
      ? 'Carrom Bot is lining up a shot...'
      : `${getSeatLabel(activeGame.currentSeat)}'s turn`;
  })();

  return (
    <div className="min-h-dvh flex flex-col bg-[radial-gradient(ellipse_at_top,_#22150D_0%,_#120B07_70%)] text-[#F8EFE2]">
      {/* Compact Header */}
      <header className="w-full max-w-[560px] mx-auto px-3 pt-2.5 pb-1.5 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (activeGame.phase === 'GAME_OVER') {
              handleDeclineOrExit();
            } else {
              setConfirmLeaveOpen(true);
            }
          }}
          aria-label="Back to dashboard"
          className="min-h-[44px] px-2.5 rounded-xl flex items-center gap-1.5 text-sm font-medium text-[#D4BE9E] hover:text-white hover:bg-white/6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Exit</span>
        </button>

        <div className="text-xs font-medium text-[#B69F80] tabular-nums">
          {mode === 'multiplayer' && roomState
            ? `Room ${roomState.roomCode} · ${playerCount}P · Turn ${activeGame.turnNumber}`
            : `Vs Bot · Turn ${activeGame.turnNumber}`}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenRules}
            aria-label="Rules"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#D4BE9E] hover:text-white hover:bg-white/6 transition-colors"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#D4BE9E] hover:text-white hover:bg-white/6 transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
          <FullscreenButton />
        </div>
      </header>

      {/* Main Arena */}
      <main className="flex-1 w-full max-w-[560px] mx-auto px-3 pb-4 flex flex-col justify-between gap-2">
        {/* Top Opponent HUD (2P/Bot) OR Multi-seat Strip (3P/4P) */}
        {playerCount === 2 ? (
          <PlayerHud
            label={mode === 'bot' ? 'Carrom Bot' : 'Opponent'}
            color={opponentColor}
            remainingCount={oppRemaining}
            playerCount={2}
            isActive={activeGame.currentTurn === opponentColor && activeGame.phase !== 'GAME_OVER'}
            isSimulating={activeGame.phase === 'SIMULATING'}
            queenState={activeGame.queenState}
            queenHolder={activeGame.queenHolder}
            disconnected={oppSlotDisconnected}
          />
        ) : (
          <div className="w-full max-w-[520px] mx-auto grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {activeGame.seats.map((seat) => {
              const slot = roomState?.players.find((p) => p.seat === seat);
              const isTurn = activeGame.currentSeat === seat && activeGame.phase !== 'GAME_OVER';
              const isMe = seat === perspectiveSeat;
              const seatColor = slot?.color ?? (seat === 'south' || seat === 'north' ? 'white' : 'black');

              return (
                <div
                  key={seat}
                  className={`px-2.5 py-2 rounded-xl border text-center transition-colors ${
                    isTurn
                      ? 'bg-[#322014] border-amber-500/70'
                      : 'bg-[#1D130D]/90 border-[#EBD3AE]/10 opacity-85'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#F8EFE2] truncate">
                    {playerCount === 4 && (
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 border ${
                          seatColor === 'white'
                            ? 'bg-[#F5EAD4] border-[#8C7046]'
                            : 'bg-[#262220] border-[#090807]'
                        }`}
                      />
                    )}
                    <span className="truncate">{isMe ? 'You' : getSeatLabel(seat)}</span>
                  </div>
                  <div className="text-xs font-bold text-amber-300 tabular-nums mt-0.5">
                    {playerCount === 3
                      ? `${activeGame.scores[seat] ?? 0} pts`
                      : `${9 - (seatColor === 'white' ? counts.white : counts.black)}/9`}
                  </div>
                  {slot && !slot.connected && (
                    <div className="text-[10px] text-red-400">Offline</div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Status Banner */}
        <div
          className={`w-full max-w-[520px] mx-auto px-3 py-1.5 rounded-lg text-center text-xs font-medium truncate ${
            disconnectCountdownSec !== null || activeGame.lastOutcome?.foul
              ? 'bg-red-950/55 text-red-200 border border-red-500/35'
              : activeGame.queenState === 'pending_cover'
              ? 'bg-amber-950/55 text-amber-200 border border-amber-500/35'
              : 'bg-[#1D130D]/90 text-[#D8C3A4] border border-[#EBD3AE]/8'
          }`}
        >
          {statusText}
        </div>

        {/* Wooden Carrom Board */}
        <CarromBoardCanvas
          pieces={renderedPieces}
          perspectiveSeat={perspectiveSeat}
          currentSeat={activeGame.currentSeat}
          canInteract={canInteract}
          aimGuideEnabled={settings.aimGuideEnabled}
          strikerPos={currentStrikerPos}
          opponentAim={opponentAim}
          pocketRipples={pocketRipples}
          onMoveStriker={handleMoveStriker}
          onAimChange={handleAimChange}
          onShoot={handleShoot}
        />

        {/* One-handed Striker Placement Slider */}
        <div className="w-full max-w-[520px] mx-auto px-3.5 py-2 rounded-xl bg-[#1D130D]/95 border border-[#EBD3AE]/10">
          <div className="flex items-center justify-between text-[11px] text-[#B69F80] mb-1.5">
            <span>Striker baseline</span>
            <span>{canInteract ? 'Slide or drag striker to shoot' : 'Wait for turn'}</span>
          </div>
          <input
            type="range"
            aria-label="Position striker along baseline"
            min={BASELINE_MIN_X}
            max={BASELINE_MAX_X}
            step={1}
            value={sliderValue}
            disabled={!canInteract}
            onChange={handleSliderChange}
            className="w-full carrom-slider"
          />
        </div>

        {/* Local Player HUD */}
        <PlayerHud
          label={playerCount === 2 ? 'You' : `You (${getSeatLabel(perspectiveSeat)})`}
          color={perspectiveColor}
          remainingCount={myRemaining}
          score={activeGame.scores[perspectiveSeat] ?? 0}
          playerCount={playerCount}
          mySeat={perspectiveSeat}
          isActive={activeGame.currentSeat === perspectiveSeat && activeGame.phase !== 'GAME_OVER'}
          isSimulating={activeGame.phase === 'SIMULATING'}
          queenState={activeGame.queenState}
          queenHolder={activeGame.queenHolder}
          queenHolderSeat={activeGame.queenHolderSeat}
        />
      </main>

      {/* Exit Confirmation Modal */}
      {confirmLeaveOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xs rounded-2xl bg-[#22160F] border border-[#EBD3AE]/16 p-5 space-y-4 shadow-2xl">
            <h2 className="text-lg font-semibold text-[#F8EFE2]">Leave Match?</h2>
            <p className="text-sm text-[#C6B193]">
              {mode === 'multiplayer'
                ? 'Leaving an active online match forfeits your seat.'
                : 'Current progress in this match will be lost.'}
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                className="flex-1 min-h-[44px] rounded-xl bg-[#2C1D14] hover:bg-[#38251A] text-sm font-medium text-[#F8EFE2] transition-colors"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeaveOpen(false);
                  onExitToDashboard();
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold text-white transition-colors"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Result Screen Modal */}
      {activeGame.phase === 'GAME_OVER' && (activeGame.winner || activeGame.winnerSeat) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#22160F] border border-[#EBD3AE]/20 p-6 text-center space-y-5 shadow-2xl">
            <div
              className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center ${
                didLocalWin ? 'bg-amber-500/20 text-amber-400' : 'bg-white/6 text-[#B69F80]'
              }`}
            >
              <Trophy className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <h2 id="result-title" className="text-2xl font-bold text-[#F8EFE2]">
                {didLocalWin
                  ? playerCount === 4
                    ? 'Your Team Won'
                    : 'You Won'
                  : mode === 'bot'
                  ? 'Carrom Bot Won'
                  : playerCount === 3 && activeGame.winnerSeat
                  ? `${getSeatLabel(activeGame.winnerSeat)} Won`
                  : playerCount === 4
                  ? `Team ${activeGame.winner === 'white' ? 'White' : 'Black'} Won`
                  : 'Opponent Won'}
              </h2>
              <p className="text-sm text-[#C6B193]">{activeGame.winReason ?? 'Match complete'}</p>
            </div>

            {playerCount === 3 ? (
              <div className="grid grid-cols-3 gap-2 py-3 px-3 rounded-xl bg-[#160F0A] border border-[#EBD3AE]/10 text-sm">
                {activeGame.seats.map((s) => (
                  <div key={s}>
                    <div className="text-[11px] text-[#9E8769]">
                      {s === perspectiveSeat ? 'You' : getSeatLabel(s)}
                    </div>
                    <div className="text-base font-bold text-[#F8EFE2] tabular-nums">
                      {activeGame.scores[s] ?? 0} pts
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 py-3 px-4 rounded-xl bg-[#160F0A] border border-[#EBD3AE]/10 text-sm">
                <div>
                  <div className="text-xs text-[#9E8769]">
                    {playerCount === 4 ? 'Your Team' : 'Your pieces'}
                  </div>
                  <div className="text-lg font-bold text-[#F8EFE2] tabular-nums">
                    {9 - myRemaining}/9
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#9E8769]">
                    {mode === 'bot'
                      ? 'Bot pieces'
                      : playerCount === 4
                      ? 'Other Team'
                      : 'Opponent'}
                  </div>
                  <div className="text-lg font-bold text-[#F8EFE2] tabular-nums">
                    {9 - oppRemaining}/9
                  </div>
                </div>
              </div>
            )}

            {mode === 'multiplayer' && rematchAcceptedCount > 0 && (
              <p className="text-xs font-medium text-amber-300 tabular-nums">
                Play Again agreed: {rematchAcceptedCount}/{playerCount} players
              </p>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={mode === 'multiplayer' && myRematchRequested}
                onClick={handlePlayAgain}
                className="w-full min-h-[48px] rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-[#190F09] font-bold text-sm transition-colors"
              >
                {mode === 'multiplayer' && myRematchRequested
                  ? `Waiting (${rematchAcceptedCount}/${playerCount})...`
                  : 'PLAY AGAIN'}
              </button>
              <button
                type="button"
                onClick={handleDeclineOrExit}
                className="w-full min-h-[46px] rounded-xl bg-[#2C1D14] hover:bg-[#38251A] border border-[#EBD3AE]/12 text-[#F8EFE2] font-semibold text-sm transition-colors"
              >
                DASHBOARD
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
