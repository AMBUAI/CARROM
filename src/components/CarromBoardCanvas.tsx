import React, { useCallback, useEffect, useRef } from 'react';
import {
  BASELINE_BOTTOM_Y,
  BASELINE_END_RADIUS,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP_Y,
  BOARD_CENTER,
  BOARD_SIZE,
  CANCEL_PULL_DISTANCE,
  COIN_RADIUS,
  MAX_PULL_DISTANCE,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  PLAY_MAX,
  PLAY_MIN,
  PLAY_SIZE,
  POCKETS,
  POCKET_RADIUS,
  STRIKER_RADIUS,
  getSeatBaselineCoords,
  getSeatRotationSteps,
} from '../../shared/carromTypes.ts';
import type { BoardPiece, SeatSide, Vec2 } from '../../shared/carromTypes.ts';
import { clamp, isSeatStrikerPlacementValid } from '../../shared/carromPhysics.ts';

export interface AimPreviewState {
  strikerPos: number;
  angle: number; // canonical angle in radians
  power: number; // 0..1
}

export interface PocketRipple {
  x: number;
  y: number;
  color: string;
  startedAt: number;
}

interface CarromBoardCanvasProps {
  pieces: readonly BoardPiece[];
  perspectiveSeat: SeatSide;
  currentSeat: SeatSide;
  canInteract: boolean;
  aimGuideEnabled: boolean;
  strikerPos: number;
  opponentAim: AimPreviewState | null;
  pocketRipples: readonly PocketRipple[];
  onMoveStriker: (newPos: number) => void;
  onAimChange: (aim: AimPreviewState | null) => void;
  onShoot: (strikerPos: number, vx: number, vy: number) => void;
}

function rotatePointCW(x: number, y: number, steps: 0 | 1 | 2 | 3): Vec2 {
  switch (steps) {
    case 0:
      return { x, y };
    case 1:
      return { x: BOARD_SIZE - y, y: x };
    case 2:
      return { x: BOARD_SIZE - x, y: BOARD_SIZE - y };
    case 3:
      return { x: y, y: BOARD_SIZE - x };
  }
}

function rotateVectorCW(dx: number, dy: number, steps: 0 | 1 | 2 | 3): Vec2 {
  switch (steps) {
    case 0:
      return { x: dx, y: dy };
    case 1:
      return { x: -dy, y: dx };
    case 2:
      return { x: -dx, y: -dy };
    case 3:
      return { x: dy, y: -dx };
  }
}

function inverseRotatePoint(vx: number, vy: number, steps: 0 | 1 | 2 | 3): Vec2 {
  const inv = ((4 - steps) % 4) as 0 | 1 | 2 | 3;
  return rotatePointCW(vx, vy, inv);
}

/**
 * Given a canonical coordinate on `seat`'s baseline, extract its scalar baseline offset.
 */
function canonicalToSeatPos(cx: number, cy: number, seat: SeatSide): number {
  const raw = seat === 'south' || seat === 'north' ? cx : cy;
  return clamp(raw, BASELINE_MIN_X, BASELINE_MAX_X);
}

function computeRayCircleHit(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  combinedRadius: number
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - combinedRadius * combinedRadius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / 2;
  return t > 0 ? t : null;
}

function drawStaticBoard(ctx: CanvasRenderingContext2D): void {
  // 1. Rich Rosewood / Mahogany Outer Frame
  const frameGrad = ctx.createLinearGradient(0, 0, BOARD_SIZE, BOARD_SIZE);
  frameGrad.addColorStop(0, '#5A321C');
  frameGrad.addColorStop(0.35, '#3E2112');
  frameGrad.addColorStop(0.7, '#2F180D');
  frameGrad.addColorStop(1, '#211008');
  ctx.fillStyle = frameGrad;
  ctx.beginPath();
  ctx.roundRect(0, 0, BOARD_SIZE, BOARD_SIZE, 30);
  ctx.fill();

  // Subtle wood grain lines on frame
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, BOARD_SIZE, BOARD_SIZE, 30);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 224, 185, 0.05)';
  ctx.lineWidth = 2;
  for (let i = -BOARD_SIZE; i < BOARD_SIZE * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 150, BOARD_SIZE);
    ctx.stroke();
  }
  // Mitered corner joint lines
  ctx.strokeStyle = 'rgba(15, 7, 3, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(PLAY_MIN, PLAY_MIN);
  ctx.moveTo(BOARD_SIZE, 0);
  ctx.lineTo(PLAY_MAX, PLAY_MIN);
  ctx.moveTo(0, BOARD_SIZE);
  ctx.lineTo(PLAY_MIN, PLAY_MAX);
  ctx.moveTo(BOARD_SIZE, BOARD_SIZE);
  ctx.lineTo(PLAY_MAX, PLAY_MAX);
  ctx.stroke();
  ctx.restore();

  // Outer brass inlay rim
  ctx.strokeStyle = 'rgba(229, 175, 86, 0.36)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(8, 8, BOARD_SIZE - 16, BOARD_SIZE - 16, 24);
  ctx.stroke();

  // Inner beveled lip around playing field
  ctx.strokeStyle = '#1B0D06';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(PLAY_MIN - 2, PLAY_MIN - 2, PLAY_SIZE + 4, PLAY_SIZE + 4, 12);
  ctx.stroke();

  // 2. Satin Birch / Maple Playing Surface
  const woodGrad = ctx.createRadialGradient(
    BOARD_CENTER,
    BOARD_CENTER,
    40,
    BOARD_CENTER,
    BOARD_CENTER,
    PLAY_SIZE * 0.8
  );
  woodGrad.addColorStop(0, '#F7E7C9');
  woodGrad.addColorStop(0.55, '#EED6AC');
  woodGrad.addColorStop(1, '#DFBE88');
  ctx.fillStyle = woodGrad;
  ctx.beginPath();
  ctx.roundRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 10);
  ctx.fill();

  // Natural wood grain striations
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 10);
  ctx.clip();
  ctx.strokeStyle = 'rgba(130, 82, 36, 0.048)';
  ctx.lineWidth = 1.4;
  for (let y = PLAY_MIN; y <= PLAY_MAX; y += 9) {
    ctx.beginPath();
    ctx.moveTo(PLAY_MIN, y);
    ctx.bezierCurveTo(
      PLAY_MIN + PLAY_SIZE * 0.33,
      y + Math.sin(y * 0.045) * 3.2,
      PLAY_MIN + PLAY_SIZE * 0.66,
      y - Math.cos(y * 0.035) * 3.2,
      PLAY_MAX,
      y
    );
    ctx.stroke();
  }
  ctx.restore();

  // Inner recessed cushion shadow
  ctx.save();
  ctx.strokeStyle = 'rgba(26, 12, 5, 0.42)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 10);
  ctx.stroke();
  ctx.restore();

  // 3. Traditional Tournament Markings
  const lineInk = '#2B1B12';
  const redInk = '#B91C1C';

  // Outer center rack ring
  ctx.strokeStyle = lineInk;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(BOARD_CENTER, BOARD_CENTER, COIN_RADIUS * 4.55, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(43, 27, 18, 0.38)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(BOARD_CENTER, BOARD_CENTER, COIN_RADIUS * 4.18, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point decorative compass petals inside center ring
  ctx.save();
  ctx.translate(BOARD_CENTER, BOARD_CENTER);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(185, 28, 28, 0.22)' : 'rgba(43, 27, 18, 0.16)';
    ctx.beginPath();
    ctx.moveTo(COIN_RADIUS * 1.2, 0);
    ctx.lineTo(COIN_RADIUS * 2.5, -6);
    ctx.lineTo(COIN_RADIUS * 4.15, 0);
    ctx.lineTo(COIN_RADIUS * 2.5, 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Queen center circle
  ctx.fillStyle = 'rgba(185, 28, 28, 0.18)';
  ctx.beginPath();
  ctx.arc(BOARD_CENTER, BOARD_CENTER, COIN_RADIUS * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = redInk;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // 4 Baselines
  const drawBaseline = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    isHorizontal: boolean
  ) => {
    const halfBand = BASELINE_END_RADIUS;
    ctx.strokeStyle = lineInk;
    ctx.lineWidth = 2.1;

    if (isHorizontal) {
      ctx.beginPath();
      ctx.moveTo(x1, y1 - halfBand);
      ctx.lineTo(x2, y2 - halfBand);
      ctx.stroke();

      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x1, y1 + halfBand);
      ctx.lineTo(x2, y2 + halfBand);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x1 - halfBand, y1);
      ctx.lineTo(x2 - halfBand, y2);
      ctx.stroke();

      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x1 + halfBand, y1);
      ctx.lineTo(x2 + halfBand, y2);
      ctx.stroke();
    }

    for (const [cx, cy] of [
      [x1, y1],
      [x2, y2],
    ]) {
      ctx.fillStyle = '#EED4A8';
      ctx.beginPath();
      ctx.arc(cx, cy, BASELINE_END_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = redInk;
      ctx.beginPath();
      ctx.arc(cx, cy, BASELINE_END_RADIUS - 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = lineInk;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, BASELINE_END_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  drawBaseline(BASELINE_MIN_X, BASELINE_BOTTOM_Y, BASELINE_MAX_X, BASELINE_BOTTOM_Y, true);
  drawBaseline(BASELINE_MIN_X, BASELINE_TOP_Y, BASELINE_MAX_X, BASELINE_TOP_Y, true);
  drawBaseline(BASELINE_TOP_Y, BASELINE_MIN_X, BASELINE_TOP_Y, BASELINE_MAX_X, false);
  drawBaseline(BASELINE_BOTTOM_Y, BASELINE_MIN_X, BASELINE_BOTTOM_Y, BASELINE_MAX_X, false);

  // 4 Diagonal Foul Lines with curved decorative arcs
  ctx.strokeStyle = 'rgba(43, 27, 18, 0.72)';
  ctx.lineWidth = 1.7;
  for (const pocket of POCKETS) {
    const dx = pocket.x - BOARD_CENTER;
    const dy = pocket.y - BOARD_CENTER;
    const dist = Math.hypot(dx, dy);
    const ux = dx / dist;
    const uy = dy / dist;

    const startDist = COIN_RADIUS * 5.65;
    const endDist = dist - POCKET_RADIUS * 1.95;

    const sx = BOARD_CENTER + ux * startDist;
    const sy = BOARD_CENTER + uy * startDist;
    const ex = BOARD_CENTER + ux * endDist;
    const ey = BOARD_CENTER + uy * endDist;

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    const angle = Math.atan2(uy, ux);
    ctx.beginPath();
    ctx.arc(ex - ux * 16, ey - uy * 16, 22, angle - 2.1, angle + 2.1);
    ctx.stroke();
  }

  // 4 Corner Pockets
  for (const pocket of POCKETS) {
    ctx.fillStyle = '#53321D';
    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS + 3.5, 0, Math.PI * 2);
    ctx.fill();

    const pGrad = ctx.createRadialGradient(
      pocket.x - 3,
      pocket.y - 3,
      3,
      pocket.x,
      pocket.y,
      POCKET_RADIUS
    );
    pGrad.addColorStop(0, '#050302');
    pGrad.addColorStop(0.72, '#100A07');
    pGrad.addColorStop(1, '#26170F');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Subtle pocket mesh ring inside well
    ctx.strokeStyle = 'rgba(217, 175, 118, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS * 0.65, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawPiece(
  ctx: CanvasRenderingContext2D,
  piece: BoardPiece,
  vx: number,
  vy: number,
  isValidStriker: boolean,
  isInteractiveTurn: boolean
): void {
  const r = piece.radius;

  // Ground shadow
  ctx.fillStyle = 'rgba(18, 9, 4, 0.36)';
  ctx.beginPath();
  ctx.arc(vx + 2.2, vy + 3.4, r + 0.6, 0, Math.PI * 2);
  ctx.fill();

  if (piece.kind === 'white') {
    const g = ctx.createRadialGradient(vx - r * 0.32, vy - r * 0.32, r * 0.1, vx, vy, r);
    g.addColorStop(0, '#FFFDF9');
    g.addColorStop(0.68, '#F2E5CD');
    g.addColorStop(1, '#C8B088');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(vx, vy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#8F754E';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(130, 100, 58, 0.38)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.35, 0, Math.PI * 2);
    ctx.stroke();
  } else if (piece.kind === 'black') {
    const g = ctx.createRadialGradient(vx - r * 0.32, vy - r * 0.32, r * 0.1, vx, vy, r);
    g.addColorStop(0, '#4B4540');
    g.addColorStop(0.62, '#221F1D');
    g.addColorStop(1, '#0F0D0C');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(vx, vy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#070605';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.35, 0, Math.PI * 2);
    ctx.stroke();
  } else if (piece.kind === 'queen') {
    const g = ctx.createRadialGradient(vx - r * 0.3, vy - r * 0.3, r * 0.1, vx, vy, r);
    g.addColorStop(0, '#FB7185');
    g.addColorStop(0.55, '#DC2626');
    g.addColorStop(1, '#7F1D1D');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(vx, vy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#650D12';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(254, 226, 226, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.64, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.21, 0, Math.PI * 2);
    ctx.fill();
  } else if (piece.kind === 'striker') {
    if (!isValidStriker) {
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(vx, vy, r + 6, 0, Math.PI * 2);
      ctx.stroke();
    } else if (isInteractiveTurn) {
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.6)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(vx, vy, r + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const g = ctx.createRadialGradient(vx - r * 0.3, vy - r * 0.3, r * 0.1, vx, vy, r);
    g.addColorStop(0, '#FFFDF9');
    g.addColorStop(0.64, '#EFE2C8');
    g.addColorStop(1, '#BC9E6F');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(vx, vy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.66, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#0F766E';
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(vx, vy, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
}

export const CarromBoardCanvas: React.FC<CarromBoardCanvasProps> = ({
  pieces,
  perspectiveSeat,
  currentSeat,
  canInteract,
  aimGuideEnabled,
  strikerPos,
  opponentAim,
  pocketRipples,
  onMoveStriker,
  onAimChange,
  onShoot,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCacheRef = useRef<HTMLCanvasElement | null>(null);
  const dragModeRef = useRef<'none' | 'aim' | 'baseline'>('none');
  const activePointerIdRef = useRef<number | null>(null);
  const localAimRef = useRef<{ angle: number; power: number; pullDist: number } | null>(null);
  const lastAimEmitRef = useRef<number>(0);

  const rotSteps = getSeatRotationSteps(perspectiveSeat);

  const ensureBgCache = useCallback((dpr: number) => {
    const targetPx = Math.round(BOARD_SIZE * dpr);
    if (bgCacheRef.current && bgCacheRef.current.width === targetPx) {
      return bgCacheRef.current;
    }
    const offscreen = document.createElement('canvas');
    offscreen.width = targetPx;
    offscreen.height = targetPx;
    const octx = offscreen.getContext('2d');
    if (octx) {
      octx.scale(dpr, dpr);
      drawStaticBoard(octx);
    }
    bgCacheRef.current = offscreen;
    return offscreen;
  }, []);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetPx = Math.round(BOARD_SIZE * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const bg = ensureBgCache(dpr);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bg, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Highlight player's bottom baseline when active
    if (canInteract) {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(BASELINE_MIN_X, BASELINE_BOTTOM_Y);
      ctx.lineTo(BASELINE_MAX_X, BASELINE_BOTTOM_Y);
      ctx.stroke();
    }

    // Pocket ripples
    const now = performance.now();
    for (const ripple of pocketRipples) {
      const age = now - ripple.startedAt;
      if (age > 280) continue;
      const t = age / 280;
      const vp = rotatePointCW(ripple.x, ripple.y, rotSteps);
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = ripple.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(vp.x, vp.y, POCKET_RADIUS * (0.7 + t * 0.65), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const strikerPiece = pieces.find((p) => p.kind === 'striker');
    const strikerValid = isSeatStrikerPlacementValid(pieces, currentSeat, strikerPos);
    const activeAim =
      localAimRef.current && localAimRef.current.pullDist >= CANCEL_PULL_DISTANCE
        ? {
            strikerPos,
            angle: localAimRef.current.angle,
            power: localAimRef.current.power,
            isLocal: true,
          }
        : opponentAim
        ? { ...opponentAim, isLocal: false }
        : null;

    if (activeAim && strikerPiece && !strikerPiece.pocketed) {
      const sx = strikerPiece.x;
      const sy = strikerPiece.y;
      const viewStriker = rotatePointCW(sx, sy, rotSteps);

      const dirX = Math.cos(activeAim.angle);
      const dirY = Math.sin(activeAim.angle);
      const viewDir = rotateVectorCW(dirX, dirY, rotSteps);

      const ringRadius = STRIKER_RADIUS + 14 + activeAim.power * 34;
      ctx.save();
      ctx.strokeStyle =
        activeAim.power > 0.78
          ? 'rgba(220, 38, 38, 0.82)'
          : activeAim.power > 0.42
          ? 'rgba(217, 119, 6, 0.85)'
          : 'rgba(16, 185, 129, 0.82)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(viewStriker.x, viewStriker.y, ringRadius, 0, Math.PI * 2 * activeAim.power);
      ctx.stroke();

      const pullTailLen = 22 + activeAim.power * 86;
      const tailX = viewStriker.x - viewDir.x * pullTailLen;
      const tailY = viewStriker.y - viewDir.y * pullTailLen;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(viewStriker.x, viewStriker.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();

      // Pull handle knob
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(tailX, tailY, 5.5, 0, Math.PI * 2);
      ctx.fill();

      if (aimGuideEnabled || !activeAim.isLocal) {
        let minT = 1e9;
        let hitPiece: BoardPiece | null = null;

        if (dirX > 1e-4) minT = Math.min(minT, (PLAY_MAX - STRIKER_RADIUS - sx) / dirX);
        else if (dirX < -1e-4) minT = Math.min(minT, (PLAY_MIN + STRIKER_RADIUS - sx) / dirX);
        if (dirY > 1e-4) minT = Math.min(minT, (PLAY_MAX - STRIKER_RADIUS - sy) / dirY);
        else if (dirY < -1e-4) minT = Math.min(minT, (PLAY_MIN + STRIKER_RADIUS - sy) / dirY);

        for (const p of pieces) {
          if (p.pocketed || p.kind === 'striker') continue;
          const t = computeRayCircleHit(sx, sy, dirX, dirY, p.x, p.y, p.radius + STRIKER_RADIUS);
          if (t !== null && t < minT) {
            minT = t;
            hitPiece = p;
          }
        }

        const maxGuideLen = activeAim.isLocal ? 420 : 220;
        const rayLen = Math.min(minT, maxGuideLen);
        const endX = viewStriker.x + viewDir.x * rayLen;
        const endY = viewStriker.y + viewDir.y * rayLen;

        ctx.strokeStyle = activeAim.isLocal
          ? 'rgba(255, 252, 240, 0.88)'
          : 'rgba(255, 252, 240, 0.42)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(viewStriker.x, viewStriker.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);

        if (activeAim.isLocal && minT <= maxGuideLen) {
          ctx.strokeStyle = 'rgba(255, 252, 240, 0.68)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(endX, endY, STRIKER_RADIUS, 0, Math.PI * 2);
          ctx.stroke();

          if (hitPiece) {
            const impactCanonicalX = sx + dirX * minT;
            const impactCanonicalY = sy + dirY * minT;
            const nx = hitPiece.x - impactCanonicalX;
            const ny = hitPiece.y - impactCanonicalY;
            const nLen = Math.hypot(nx, ny) || 1;
            const vTarget = rotatePointCW(hitPiece.x, hitPiece.y, rotSteps);
            const vNorm = rotateVectorCW(nx / nLen, ny / nLen, rotSteps);

            ctx.strokeStyle = 'rgba(245, 158, 11, 0.88)';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(vTarget.x, vTarget.y);
            ctx.lineTo(vTarget.x + vNorm.x * 85, vTarget.y + vNorm.y * 85);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      ctx.restore();
    } else if (localAimRef.current && strikerPiece && !strikerPiece.pocketed) {
      const viewStriker = rotatePointCW(strikerPiece.x, strikerPiece.y, rotSteps);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(viewStriker.x, viewStriker.y, STRIKER_RADIUS + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of pieces) {
      if (p.pocketed || p.kind === 'striker') continue;
      const vp = rotatePointCW(p.x, p.y, rotSteps);
      drawPiece(ctx, p, vp.x, vp.y, true, false);
    }

    if (strikerPiece && !strikerPiece.pocketed) {
      const vp = rotatePointCW(strikerPiece.x, strikerPiece.y, rotSteps);
      drawPiece(ctx, strikerPiece, vp.x, vp.y, strikerValid, canInteract);
    }

    ctx.restore();
  }, [aimGuideEnabled, canInteract, currentSeat, ensureBgCache, opponentAim, pieces, pocketRipples, rotSteps, strikerPos]);

  useEffect(() => {
    drawFrame();
  }, [drawFrame]);

  const getBoardCoordsFromEvent = useCallback((e: React.PointerEvent<HTMLCanvasElement>): Vec2 => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: BOARD_CENTER, y: BOARD_CENTER };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * BOARD_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * BOARD_SIZE,
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canInteract) return;
    if (activePointerIdRef.current !== null) return;

    const viewPos = getBoardCoordsFromEvent(e);
    const canonPos = inverseRotatePoint(viewPos.x, viewPos.y, rotSteps);
    const striker = pieces.find((p) => p.kind === 'striker');
    if (!striker || striker.pocketed) return;

    const distToStriker = Math.hypot(canonPos.x - striker.x, canonPos.y - striker.y);

    if (distToStriker <= STRIKER_RADIUS * 2.5) {
      activePointerIdRef.current = e.pointerId;
      dragModeRef.current = 'aim';
      e.currentTarget.setPointerCapture(e.pointerId);
      localAimRef.current = { angle: -Math.PI / 2, power: 0, pullDist: 0 };
      drawFrame();
      return;
    }

    if (
      Math.abs(viewPos.y - BASELINE_BOTTOM_Y) <= 44 &&
      viewPos.x >= BASELINE_MIN_X - 24 &&
      viewPos.x <= BASELINE_MAX_X + 24
    ) {
      activePointerIdRef.current = e.pointerId;
      dragModeRef.current = 'baseline';
      e.currentTarget.setPointerCapture(e.pointerId);
      const targetPos = canonicalToSeatPos(canonPos.x, canonPos.y, currentSeat);
      if (isSeatStrikerPlacementValid(pieces, currentSeat, targetPos)) {
        onMoveStriker(targetPos);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canInteract) return;
    if (activePointerIdRef.current !== e.pointerId) return;

    const viewPos = getBoardCoordsFromEvent(e);
    const canonPos = inverseRotatePoint(viewPos.x, viewPos.y, rotSteps);

    if (dragModeRef.current === 'baseline') {
      const targetPos = canonicalToSeatPos(canonPos.x, canonPos.y, currentSeat);
      if (isSeatStrikerPlacementValid(pieces, currentSeat, targetPos)) {
        onMoveStriker(targetPos);
      }
      return;
    }

    if (dragModeRef.current === 'aim') {
      const strikerCoords = getSeatBaselineCoords(currentSeat, strikerPos);
      const dx = strikerCoords.x - canonPos.x;
      const dy = strikerCoords.y - canonPos.y;
      const pullDist = Math.hypot(dx, dy);

      if (pullDist < CANCEL_PULL_DISTANCE) {
        localAimRef.current = { angle: 0, power: 0, pullDist };
        onAimChange(null);
        drawFrame();
        return;
      }

      const angle = Math.atan2(dy, dx);
      const clampedPull = clamp(pullDist, CANCEL_PULL_DISTANCE, MAX_PULL_DISTANCE);
      const power = (clampedPull - CANCEL_PULL_DISTANCE) / (MAX_PULL_DISTANCE - CANCEL_PULL_DISTANCE);
      localAimRef.current = { angle, power, pullDist };

      const now = performance.now();
      if (now - lastAimEmitRef.current > 45) {
        lastAimEmitRef.current = now;
        onAimChange({ strikerPos, angle, power });
      }
      drawFrame();
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const mode = dragModeRef.current;
    dragModeRef.current = 'none';

    if (mode === 'aim') {
      const aim = localAimRef.current;
      localAimRef.current = null;
      onAimChange(null);

      if (
        !cancelled &&
        canInteract &&
        aim &&
        aim.pullDist >= CANCEL_PULL_DISTANCE &&
        isSeatStrikerPlacementValid(pieces, currentSeat, strikerPos)
      ) {
        const speed = MIN_SHOT_SPEED + aim.power * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
        const vx = Math.cos(aim.angle) * speed;
        const vy = Math.sin(aim.angle) * speed;
        onShoot(strikerPos, vx, vy);
      } else {
        drawFrame();
      }
    }
  };

  return (
    <div className="relative w-full aspect-square max-w-[520px] mx-auto select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        className="w-full h-full block rounded-[24px] shadow-[0_24px_64px_rgba(0,0,0,0.72),0_0_0_1px_rgba(235,211,174,0.12)] touch-none cursor-grab active:cursor-grabbing"
      />
    </div>
  );
};
