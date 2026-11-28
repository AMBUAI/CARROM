import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  COIN_RADIUS,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  PLAY_MAX,
  PLAY_MIN,
  POCKETS,
  STRIKER_RADIUS,
  getBaselineY,
} from './carromTypes.ts';
import type { BoardPiece, CarromGameState, PlayerColor } from './carromTypes.ts';
import {
  clamp,
  findNearestValidStrikerX,
  isStrikerPlacementValid,
} from './carromPhysics.ts';

export interface BotShotDecision {
  strikerX: number;
  vx: number;
  vy: number;
}

interface CandidateShot {
  strikerX: number;
  angle: number;
  speed: number;
  cutDot: number;
  distTotal: number;
  heuristic: number;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function isPathClear(
  pieces: readonly BoardPiece[],
  ignoreId: string,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  corridorRadius: number
): boolean {
  for (const p of pieces) {
    if (p.pocketed || p.kind === 'striker' || p.id === ignoreId) continue;
    const minDist = p.radius + corridorRadius;
    if (pointToSegmentDistSq(p.x, p.y, ax, ay, bx, by) < minDist * minDist) {
      return false;
    }
  }
  return true;
}

/**
 * Simple ray check to avoid aiming the striker straight into a pocket on a miss.
 */
function aimsDirectlyAtPocket(sx: number, sy: number, angle: number): boolean {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (const pocket of POCKETS) {
    const px = pocket.x - sx;
    const py = pocket.y - sy;
    const proj = px * dx + py * dy;
    if (proj <= 0) continue;
    const perpDist = Math.abs(px * dy - py * dx);
    if (perpDist < 16) return true;
  }
  return false;
}

/**
 * Box-Muller / triangular human-like jitter centered around 0 in [-1, 1]
 */
function humanError(): number {
  return (Math.random() - Math.random());
}

/**
 * Average human-level Carrom Bot:
 * - Looks for realistic open pocket shots using geometry & path clearance (no superhuman physics lookahead)
 * - Chooses from top plausible shots with slight human aim & power imprecision
 * - Makes straightforward shots reliably while naturally missing tricky cuts and long shots
 */
export function chooseBotShot(
  state: CarromGameState,
  botColor: PlayerColor = 'black'
): BotShotDecision {
  const baselineY = getBaselineY(botColor);
  const validXs: number[] = [];
  for (let x = BASELINE_MIN_X; x <= BASELINE_MAX_X; x += 36) {
    if (isStrikerPlacementValid(state.pieces, botColor, x)) {
      validXs.push(x);
    }
  }
  if (validXs.length === 0) {
    validXs.push(findNearestValidStrikerX(state.pieces, botColor, BOARD_CENTER));
  }

  const mustCoverQueen =
    state.queenState === 'pending_cover' && state.queenHolder === botColor;

  const targetPieces = state.pieces.filter((p) => {
    if (p.pocketed || p.kind === 'striker') return false;
    if (p.kind === botColor) return true;
    if (p.kind === 'queen' && !mustCoverQueen && state.queenState === 'on_board') {
      const ownLeft = state.pieces.filter((o) => o.kind === botColor && !o.pocketed).length;
      return ownLeft <= 1;
    }
    return false;
  });

  // Opening break shot when board is densely packed
  const activeCount = state.pieces.filter((p) => !p.pocketed && p.kind !== 'striker').length;
  if (activeCount >= 18 && state.turnNumber <= 2) {
    const offset = (Math.random() - 0.5) * 70;
    const sx = findNearestValidStrikerX(state.pieces, botColor, BOARD_CENTER + offset);
    const dx = BOARD_CENTER + (Math.random() - 0.5) * 28 - sx;
    const dy = BOARD_CENTER - baselineY;
    const angle = Math.atan2(dy, dx);
    const speed = 1320 + Math.random() * 260;
    return {
      strikerX: sx,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    };
  }

  const candidates: CandidateShot[] = [];

  for (const target of targetPieces) {
    for (const pocket of POCKETS) {
      const tpx = pocket.x - target.x;
      const tpy = pocket.y - target.y;
      const distTP = Math.hypot(tpx, tpy);
      if (distTP < 1) continue;

      const dirTPx = tpx / distTP;
      const dirTPy = tpy / distTP;

      const contactDist = target.radius + STRIKER_RADIUS;
      const ghostX = target.x - dirTPx * contactDist;
      const ghostY = target.y - dirTPy * contactDist;

      if (
        ghostX < PLAY_MIN + STRIKER_RADIUS ||
        ghostX > PLAY_MAX - STRIKER_RADIUS ||
        ghostY < PLAY_MIN + STRIKER_RADIUS ||
        ghostY > PLAY_MAX - STRIKER_RADIUS
      ) {
        continue;
      }

      const tpClear = isPathClear(
        state.pieces,
        target.id,
        target.x,
        target.y,
        pocket.x,
        pocket.y,
        COIN_RADIUS * 0.92
      );

      for (const sx of validXs) {
        const sgx = ghostX - sx;
        const sgy = ghostY - baselineY;
        const distSG = Math.hypot(sgx, sgy);
        if (distSG < 25) continue;

        const dirSGx = sgx / distSG;
        const dirSGy = sgy / distSG;

        const cutDot = dirSGx * dirTPx + dirSGy * dirTPy;
        // Average player struggles with steep thin cuts
        if (cutDot < 0.44) continue;

        const sgClear = isPathClear(
          state.pieces,
          target.id,
          sx,
          baselineY,
          ghostX,
          ghostY,
          STRIKER_RADIUS * 0.88
        );

        if (!tpClear || !sgClear) continue;

        const angle = Math.atan2(dirSGy, dirSGx);
        if (aimsDirectlyAtPocket(sx, baselineY, angle)) continue;

        let heuristic = cutDot * 110 - distTP * 0.08 - distSG * 0.05;
        if (target.kind === 'queen') heuristic += mustCoverQueen ? -40 : 12;

        const baseSpeed = clamp(
          Math.sqrt(2 * 440 * (distSG + distTP * 1.25)) / Math.max(0.5, cutDot),
          MIN_SHOT_SPEED + 190,
          MAX_SHOT_SPEED * 0.86
        );

        candidates.push({
          strikerX: sx,
          angle,
          speed: baseSpeed,
          cutDot,
          distTotal: distSG + distTP,
          heuristic,
        });
      }
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.heuristic - a.heuristic);

    // Pick among the top 3 plausible shots so Bot doesn't play deterministically robotic
    const poolSize = Math.min(3, candidates.length);
    const chosen = candidates[Math.floor(Math.random() * poolSize)];

    // Add average-player human imprecision:
    // Straighter, closer shots have less scatter (~3.2 deg); steeper/longer cuts have more (~6.2 deg).
    const difficultyFactor = clamp((1 - chosen.cutDot) * 1.1 + chosen.distTotal / 1400, 0.25, 1.0);
    const maxAngleErrorRad = (3.4 + difficultyFactor * 4.2) * (Math.PI / 180);
    const noisyAngle = chosen.angle + humanError() * maxAngleErrorRad;

    const powerFactor = 1 + humanError() * (0.09 + difficultyFactor * 0.08);
    const noisySpeed = clamp(chosen.speed * powerFactor, MIN_SHOT_SPEED + 140, MAX_SHOT_SPEED * 0.90);

    // Slight striker placement imperfection along baseline
    const noisyStrikerX = findNearestValidStrikerX(
      state.pieces,
      botColor,
      chosen.strikerX + humanError() * 8
    );

    return {
      strikerX: noisyStrikerX,
      vx: Math.cos(noisyAngle) * noisySpeed,
      vy: Math.sin(noisyAngle) * noisySpeed,
    };
  }

  // Fallback defensive / cluster nudge shot when no clean direct pocket exists
  const ownPieces = state.pieces.filter((p) => !p.pocketed && p.kind === botColor);
  const target = ownPieces[Math.floor(Math.random() * ownPieces.length)];
  const safeX = validXs[Math.floor(Math.random() * validXs.length)] ?? BOARD_CENTER;

  if (target) {
    const dx = target.x - safeX;
    const dy = target.y - baselineY;
    const angle = Math.atan2(dy, dx) + humanError() * 0.08;
    const speed = clamp(560 + Math.random() * 420, 480, 1050);
    return {
      strikerX: safeX,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    };
  }

  const dx = BOARD_CENTER - safeX;
  const dy = BOARD_CENTER - baselineY;
  const dist = Math.hypot(dx, dy) || 1;
  return {
    strikerX: safeX,
    vx: (dx / dist) * 620,
    vy: (dy / dist) * 620,
  };
}
