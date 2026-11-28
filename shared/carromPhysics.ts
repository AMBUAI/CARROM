import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  COIN_MASS,
  COIN_RADIUS,
  FIXED_DT,
  MAX_SHOT_SPEED,
  MAX_SIMULATION_TICKS,
  PHYSICS_SUBSTEPS,
  PLAY_MAX,
  PLAY_MIN,
  POCKET_CAPTURE_RADIUS,
  POCKETS,
  STRIKER_MASS,
  STRIKER_RADIUS,
  getBaselineY,
  getSeatBaselineCoords,
} from './carromTypes.ts';
import type {
  BoardPiece,
  CollisionEvent,
  PieceKind,
  PlayerColor,
  PocketEvent,
  SeatSide,
} from './carromTypes.ts';

const RESTITUTION_PIECE = 0.89;
const RESTITUTION_WALL = 0.82;
const COULOMB_FRICTION = 290;
const LINEAR_DAMPING = 0.34;
const STOP_SPEED = 9;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clonePieces(pieces: readonly BoardPiece[]): BoardPiece[] {
  return pieces.map((p) => ({ ...p }));
}

export function createInitialPieces(): BoardPiece[] {
  const pieces: BoardPiece[] = [];
  const d1 = COIN_RADIUS * 2 + 0.65;
  const sqrt3 = Math.sqrt(3);

  // Center Red Queen
  pieces.push({
    id: 'queen',
    kind: 'queen',
    x: BOARD_CENTER,
    y: BOARD_CENTER,
    vx: 0,
    vy: 0,
    radius: COIN_RADIUS,
    mass: COIN_MASS,
    pocketed: false,
  });

  // Inner ring of 6 pieces (alternating white and black)
  const innerAnglesDeg = [30, 90, 150, 210, 270, 330];
  let whiteIdx = 1;
  let blackIdx = 1;

  for (let i = 0; i < innerAnglesDeg.length; i++) {
    const rad = (innerAnglesDeg[i] * Math.PI) / 180;
    const kind: PieceKind = i % 2 === 0 ? 'white' : 'black';
    const id = kind === 'white' ? `w${whiteIdx++}` : `b${blackIdx++}`;
    pieces.push({
      id,
      kind,
      x: BOARD_CENTER + Math.cos(rad) * d1,
      y: BOARD_CENTER + Math.sin(rad) * d1,
      vx: 0,
      vy: 0,
      radius: COIN_RADIUS,
      mass: COIN_MASS,
      pocketed: false,
    });
  }

  // Outer ring: 6 white vertices + 6 black edge-midpoints
  for (let i = 0; i < 6; i++) {
    const vertexRad = ((i * 60 + 30) * Math.PI) / 180;
    pieces.push({
      id: `w${whiteIdx++}`,
      kind: 'white',
      x: BOARD_CENTER + Math.cos(vertexRad) * (d1 * 2),
      y: BOARD_CENTER + Math.sin(vertexRad) * (d1 * 2),
      vx: 0,
      vy: 0,
      radius: COIN_RADIUS,
      mass: COIN_MASS,
      pocketed: false,
    });

    const edgeRad = (i * 60 * Math.PI) / 180;
    pieces.push({
      id: `b${blackIdx++}`,
      kind: 'black',
      x: BOARD_CENTER + Math.cos(edgeRad) * (d1 * sqrt3),
      y: BOARD_CENTER + Math.sin(edgeRad) * (d1 * sqrt3),
      vx: 0,
      vy: 0,
      radius: COIN_RADIUS,
      mass: COIN_MASS,
      pocketed: false,
    });
  }

  // Striker starts ready on South baseline
  pieces.push({
    id: 'striker',
    kind: 'striker',
    x: BOARD_CENTER,
    y: getBaselineY('white'),
    vx: 0,
    vy: 0,
    radius: STRIKER_RADIUS,
    mass: STRIKER_MASS,
    pocketed: false,
  });

  return pieces;
}

export function isSeatStrikerPlacementValid(
  pieces: readonly BoardPiece[],
  seat: SeatSide,
  candidatePos: number
): boolean {
  if (!Number.isFinite(candidatePos)) return false;
  if (candidatePos < BASELINE_MIN_X || candidatePos > BASELINE_MAX_X) return false;
  const coords = getSeatBaselineCoords(seat, candidatePos);

  for (const p of pieces) {
    if (p.pocketed || p.kind === 'striker') continue;
    const dx = p.x - coords.x;
    const dy = p.y - coords.y;
    const minDist = p.radius + STRIKER_RADIUS + 1.5;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }
  return true;
}

export function findNearestValidSeatStrikerPos(
  pieces: readonly BoardPiece[],
  seat: SeatSide,
  preferredPos: number = BOARD_CENTER
): number {
  const clamped = clamp(preferredPos, BASELINE_MIN_X, BASELINE_MAX_X);
  if (isSeatStrikerPlacementValid(pieces, seat, clamped)) {
    return clamped;
  }

  const step = 4;
  for (let offset = step; offset <= BASELINE_MAX_X - BASELINE_MIN_X; offset += step) {
    const right = clamped + offset;
    if (right <= BASELINE_MAX_X && isSeatStrikerPlacementValid(pieces, seat, right)) {
      return right;
    }
    const left = clamped - offset;
    if (left >= BASELINE_MIN_X && isSeatStrikerPlacementValid(pieces, seat, left)) {
      return left;
    }
  }

  return clamped;
}

export function isStrikerPlacementValid(
  pieces: readonly BoardPiece[],
  player: PlayerColor,
  candidateX: number
): boolean {
  return isSeatStrikerPlacementValid(pieces, player === 'white' ? 'south' : 'north', candidateX);
}

export function findNearestValidStrikerX(
  pieces: readonly BoardPiece[],
  player: PlayerColor,
  preferredX: number = BOARD_CENTER
): number {
  return findNearestValidSeatStrikerPos(pieces, player === 'white' ? 'south' : 'north', preferredX);
}

export function findReturnSpotNearCenter(pieces: readonly BoardPiece[]): { x: number; y: number } {
  const isClear = (x: number, y: number): boolean => {
    if (x < PLAY_MIN + COIN_RADIUS + 4 || x > PLAY_MAX - COIN_RADIUS - 4) return false;
    if (y < PLAY_MIN + COIN_RADIUS + 4 || y > PLAY_MAX - COIN_RADIUS - 4) return false;
    for (const p of pieces) {
      if (p.pocketed || p.kind === 'striker') continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const minDist = p.radius + COIN_RADIUS + 1.2;
      if (dx * dx + dy * dy < minDist * minDist) return false;
    }
    return true;
  };

  if (isClear(BOARD_CENTER, BOARD_CENTER)) {
    return { x: BOARD_CENTER, y: BOARD_CENTER };
  }

  const ringStep = 4;
  for (let r = ringStep; r <= 240; r += ringStep) {
    const samples = Math.max(12, Math.floor((2 * Math.PI * r) / 10));
    for (let i = 0; i < samples; i++) {
      const angle = (i * 2 * Math.PI) / samples;
      const x = BOARD_CENTER + Math.cos(angle) * r;
      const y = BOARD_CENTER + Math.sin(angle) * r;
      if (isClear(x, y)) {
        return { x, y };
      }
    }
  }

  return { x: BOARD_CENTER, y: BOARD_CENTER };
}

export function arePiecesSettled(pieces: readonly BoardPiece[]): boolean {
  for (const p of pieces) {
    if (p.pocketed) continue;
    if (p.vx !== 0 || p.vy !== 0) return false;
  }
  return true;
}

export interface StepPhysicsResult {
  settled: boolean;
  newPockets: PocketEvent[];
  collisions: CollisionEvent[];
}

export function stepPhysics(
  pieces: BoardPiece[],
  dt: number = FIXED_DT,
  existingPocketCount: number = 0
): StepPhysicsResult {
  const subDt = dt / PHYSICS_SUBSTEPS;
  const newPockets: PocketEvent[] = [];
  const collisions: CollisionEvent[] = [];
  let pocketOrder = existingPocketCount;

  for (let sub = 0; sub < PHYSICS_SUBSTEPS; sub++) {
    // 1. Integrate velocities + apply friction
    for (const p of pieces) {
      if (p.pocketed) continue;
      if (p.vx === 0 && p.vy === 0) continue;

      p.x += p.vx * subDt;
      p.y += p.vy * subDt;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed <= STOP_SPEED) {
        p.vx = 0;
        p.vy = 0;
      } else {
        const dampedSpeed = speed * Math.exp(-LINEAR_DAMPING * subDt) - COULOMB_FRICTION * subDt;
        if (dampedSpeed <= STOP_SPEED) {
          p.vx = 0;
          p.vy = 0;
        } else {
          const scale = dampedSpeed / speed;
          p.vx *= scale;
          p.vy *= scale;
        }
      }
    }

    // 2. Pocket capture check before wall clamp
    for (const p of pieces) {
      if (p.pocketed) continue;
      for (let idx = 0; idx < POCKETS.length; idx++) {
        const pocket = POCKETS[idx];
        const dx = p.x - pocket.x;
        const dy = p.y - pocket.y;
        const captureR = p.kind === 'striker' ? POCKET_CAPTURE_RADIUS - 1.5 : POCKET_CAPTURE_RADIUS;
        if (dx * dx + dy * dy <= captureR * captureR) {
          p.pocketed = true;
          p.vx = 0;
          p.vy = 0;
          p.x = pocket.x;
          p.y = pocket.y;
          pocketOrder += 1;
          newPockets.push({
            pieceId: p.id,
            kind: p.kind,
            pocketIndex: idx,
            order: pocketOrder,
          });
          break;
        }
      }
    }

    // 3. Wall collisions
    for (const p of pieces) {
      if (p.pocketed) continue;
      const minBound = PLAY_MIN + p.radius;
      const maxBound = PLAY_MAX - p.radius;

      if (p.x < minBound) {
        p.x = minBound;
        if (p.vx < 0) {
          const impact = Math.abs(p.vx);
          p.vx = -p.vx * RESTITUTION_WALL;
          if (impact > 40) {
            collisions.push({ type: 'wall', intensity: Math.min(1, impact / MAX_SHOT_SPEED), x: p.x, y: p.y });
          }
        }
      } else if (p.x > maxBound) {
        p.x = maxBound;
        if (p.vx > 0) {
          const impact = Math.abs(p.vx);
          p.vx = -p.vx * RESTITUTION_WALL;
          if (impact > 40) {
            collisions.push({ type: 'wall', intensity: Math.min(1, impact / MAX_SHOT_SPEED), x: p.x, y: p.y });
          }
        }
      }

      if (p.y < minBound) {
        p.y = minBound;
        if (p.vy < 0) {
          const impact = Math.abs(p.vy);
          p.vy = -p.vy * RESTITUTION_WALL;
          if (impact > 40) {
            collisions.push({ type: 'wall', intensity: Math.min(1, impact / MAX_SHOT_SPEED), x: p.x, y: p.y });
          }
        }
      } else if (p.y > maxBound) {
        p.y = maxBound;
        if (p.vy > 0) {
          const impact = Math.abs(p.vy);
          p.vy = -p.vy * RESTITUTION_WALL;
          if (impact > 40) {
            collisions.push({ type: 'wall', intensity: Math.min(1, impact / MAX_SHOT_SPEED), x: p.x, y: p.y });
          }
        }
      }
    }

    // 4. Piece-piece collisions
    const n = pieces.length;
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < n; i++) {
        const a = pieces[i];
        if (a.pocketed) continue;

        for (let j = i + 1; j < n; j++) {
          const b = pieces[j];
          if (b.pocketed) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.radius + b.radius;
          const distSq = dx * dx + dy * dy;

          if (distSq >= minDist * minDist) continue;

          let dist = Math.sqrt(distSq);
          let nx: number;
          let ny: number;

          if (dist < 1e-6) {
            nx = 1;
            ny = 0;
            dist = 0;
          } else {
            nx = dx / dist;
            ny = dy / dist;
          }

          const invMassA = 1 / a.mass;
          const invMassB = 1 / b.mass;
          const invMassSum = invMassA + invMassB;
          const overlap = minDist - dist;

          const correction = (overlap + 0.01) / invMassSum;
          a.x -= nx * correction * invMassA;
          a.y -= ny * correction * invMassA;
          b.x += nx * correction * invMassB;
          b.y += ny * correction * invMassB;

          if (iter === 0) {
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal < 0) {
              const jImpulse = (-(1 + RESTITUTION_PIECE) * velAlongNormal) / invMassSum;
              const ix = jImpulse * nx;
              const iy = jImpulse * ny;

              a.vx -= ix * invMassA;
              a.vy -= iy * invMassA;
              b.vx += ix * invMassB;
              b.vy += iy * invMassB;

              const impact = Math.abs(velAlongNormal);
              if (impact > 28) {
                collisions.push({
                  type: 'piece',
                  intensity: Math.min(1, impact / MAX_SHOT_SPEED),
                  x: a.x + nx * a.radius,
                  y: a.y + ny * a.radius,
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    settled: arePiecesSettled(pieces),
    newPockets,
    collisions,
  };
}

export interface FullShotSimulation {
  finalPieces: BoardPiece[];
  pockets: PocketEvent[];
  ticks: number;
}

export function simulateShotForSeat(
  initialPieces: readonly BoardPiece[],
  seat: SeatSide,
  strikerPos: number,
  vx: number,
  vy: number
): FullShotSimulation {
  const pieces = clonePieces(initialPieces);
  const striker = pieces.find((p) => p.kind === 'striker');
  if (!striker) {
    throw new Error('Striker piece missing from board');
  }

  const coords = getSeatBaselineCoords(seat, strikerPos);
  striker.pocketed = false;
  striker.x = coords.x;
  striker.y = coords.y;
  striker.vx = vx;
  striker.vy = vy;

  const pockets: PocketEvent[] = [];
  let ticks = 0;

  while (ticks < MAX_SIMULATION_TICKS) {
    const res = stepPhysics(pieces, FIXED_DT, pockets.length);
    if (res.newPockets.length > 0) {
      pockets.push(...res.newPockets);
    }
    ticks += 1;
    if (res.settled) break;
  }

  for (const p of pieces) {
    p.vx = 0;
    p.vy = 0;
  }

  return {
    finalPieces: pieces,
    pockets,
    ticks,
  };
}

export function simulateShotToRest(
  initialPieces: readonly BoardPiece[],
  player: PlayerColor,
  strikerX: number,
  vx: number,
  vy: number
): FullShotSimulation {
  return simulateShotForSeat(
    initialPieces,
    player === 'white' ? 'south' : 'north',
    strikerX,
    vx,
    vy
  );
}
