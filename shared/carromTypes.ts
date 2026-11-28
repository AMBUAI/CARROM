export type PlayerColor = 'white' | 'black';
export type SeatSide = 'south' | 'east' | 'north' | 'west';
export type PlayerCount = 2 | 3 | 4;
export type PieceKind = 'white' | 'black' | 'queen' | 'striker';
export type GameMode = 'bot' | 'multiplayer';
export type MatchPhase = 'AIMING' | 'SIMULATING' | 'GAME_OVER';

export interface Vec2 {
  x: number;
  y: number;
}

export interface BoardPiece {
  id: string;
  kind: PieceKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  pocketed: boolean;
}

export interface PocketEvent {
  pieceId: string;
  kind: PieceKind;
  pocketIndex: number;
  order: number;
}

export interface CollisionEvent {
  type: 'piece' | 'wall';
  intensity: number;
  x: number;
  y: number;
}

export interface TurnOutcome {
  turnNumber: number;
  shooterSeat: SeatSide;
  shooterColor: PlayerColor | 'any';
  nextSeat: SeatSide;
  pocketedThisTurn: PieceKind[];
  returnedPieces: PieceKind[];
  foul: boolean;
  foulReason: string | null;
  queenAction: 'none' | 'pending_cover' | 'covered' | 'returned';
  winnerSeat: SeatSide | null;
  winnerColor: PlayerColor | null;
  winReason: string | null;
  statusMessage: string;
}

export interface CarromGameState {
  playerCount: PlayerCount;
  seats: SeatSide[];
  pieces: BoardPiece[];
  currentSeat: SeatSide;
  currentTurn: PlayerColor;
  phase: MatchPhase;
  queenState: 'on_board' | 'pending_cover' | 'covered';
  queenHolder: PlayerColor | null;
  queenHolderSeat: SeatSide | null;
  scores: Record<SeatSide, number>;
  strikerPos: number; // scalar along active seat baseline [BASELINE_MIN_X .. BASELINE_MAX_X]
  strikerX: number; // canonical x (kept synced for renderer)
  strikerY: number; // canonical y (kept synced for renderer)
  turnNumber: number;
  winner: PlayerColor | null;
  winnerSeat: SeatSide | null;
  winReason: string | null;
  lastOutcome: TurnOutcome | null;
}

export interface ShotInput {
  shotId: string;
  seat: SeatSide;
  strikerPos: number;
  vx: number;
  vy: number;
}

export interface GameSettings {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  aimGuideEnabled: boolean;
}

export const BOARD_SIZE = 800;
export const FRAME_WIDTH = 52;
export const PLAY_MIN = FRAME_WIDTH;
export const PLAY_MAX = BOARD_SIZE - FRAME_WIDTH;
export const PLAY_SIZE = PLAY_MAX - PLAY_MIN;
export const BOARD_CENTER = BOARD_SIZE / 2;

export const COIN_RADIUS = 17;
export const STRIKER_RADIUS = 22.5;
export const COIN_MASS = 1.0;
export const STRIKER_MASS = 2.6;

export const POCKET_OFFSET = 32;
export const POCKET_RADIUS = 28;
export const POCKET_CAPTURE_RADIUS = 24.5;

export const BASELINE_BOTTOM_Y = 634;
export const BASELINE_TOP_Y = 166;
export const BASELINE_LEFT_X = 166;
export const BASELINE_RIGHT_X = 634;
export const BASELINE_MIN_X = 164;
export const BASELINE_MAX_X = 636;
export const BASELINE_END_RADIUS = 14;

export const MIN_SHOT_SPEED = 160;
export const MAX_SHOT_SPEED = 1750;
export const MAX_PULL_DISTANCE = 155;
export const CANCEL_PULL_DISTANCE = 18;

export const FIXED_DT = 1 / 120;
export const PHYSICS_SUBSTEPS = 2;
export const MAX_SIMULATION_TICKS = 120 * 14;

export const POCKETS: readonly Vec2[] = [
  { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET },
  { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET },
  { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET },
  { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET },
] as const;

export function getSeatsForCount(count: PlayerCount): SeatSide[] {
  if (count === 2) return ['south', 'north'];
  if (count === 3) return ['south', 'east', 'north'];
  return ['south', 'east', 'north', 'west'];
}

export function getSeatTeamColor(seat: SeatSide, count: PlayerCount): PlayerColor {
  if (count === 2) {
    return seat === 'south' ? 'white' : 'black';
  }
  if (count === 4) {
    return seat === 'south' || seat === 'north' ? 'white' : 'black';
  }
  // 3-player is free-for-all; assign a display color tag for HUD consistency
  return seat === 'south' ? 'white' : 'black';
}

export function getSeatLabel(seat: SeatSide): string {
  switch (seat) {
    case 'south':
      return 'South';
    case 'east':
      return 'East';
    case 'north':
      return 'North';
    case 'west':
      return 'West';
  }
}

/**
 * Number of 90-degree clockwise rotations around BOARD_CENTER needed
 * so that `seat` sits at the bottom of the screen.
 */
export function getSeatRotationSteps(seat: SeatSide): 0 | 1 | 2 | 3 {
  switch (seat) {
    case 'south':
      return 0;
    case 'east':
      return 1;
    case 'north':
      return 2;
    case 'west':
      return 3;
  }
}

export function getSeatBaselineCoords(seat: SeatSide, pos: number): Vec2 {
  switch (seat) {
    case 'south':
      return { x: pos, y: BASELINE_BOTTOM_Y };
    case 'north':
      return { x: pos, y: BASELINE_TOP_Y };
    case 'east':
      return { x: BASELINE_RIGHT_X, y: pos };
    case 'west':
      return { x: BASELINE_LEFT_X, y: pos };
  }
}

export function getBaselineY(player: PlayerColor): number {
  return player === 'white' ? BASELINE_BOTTOM_Y : BASELINE_TOP_Y;
}
