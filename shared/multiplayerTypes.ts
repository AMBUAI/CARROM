import type {
  CarromGameState,
  PlayerColor,
  PlayerCount,
  SeatSide,
} from './carromTypes.ts';

export type RoomStatus = 'WAITING' | 'PLAYING' | 'FINISHED';

export interface PlayerSlotPublic {
  seat: SeatSide;
  color: PlayerColor;
  connected: boolean;
  ready: boolean;
  rematchRequested: boolean;
  disconnectedAt: number | null;
}

export interface RoomPublicState {
  roomCode: string;
  playerCount: PlayerCount;
  status: RoomStatus;
  mySeat: SeatSide;
  myColor: PlayerColor;
  players: PlayerSlotPublic[];
  game: CarromGameState;
  reconnectGraceMs: number;
  disconnectDeadlines: Partial<Record<SeatSide, number>>;
}

export interface CompactPieceSnapshot {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export type ClientToServerMessage =
  | { type: 'room:create'; playerCount?: PlayerCount }
  | { type: 'room:join'; roomCode: string }
  | { type: 'room:rejoin'; roomCode: string; playerToken: string }
  | { type: 'room:ready'; ready: boolean }
  | { type: 'room:leave' }
  | { type: 'game:move_striker'; strikerPos: number }
  | { type: 'game:aim_preview'; aim: { strikerPos: number; angle: number; power: number } | null }
  | { type: 'game:shoot'; shotId: string; strikerPos: number; vx: number; vy: number }
  | { type: 'game:rematch_vote'; accept: boolean };

export type ServerToClientMessage =
  | {
      type: 'room:joined';
      playerToken: string;
      state: RoomPublicState;
    }
  | {
      type: 'room:state';
      state: RoomPublicState;
    }
  | {
      type: 'room:error';
      code:
        | 'INVALID_CODE'
        | 'ROOM_NOT_FOUND'
        | 'ROOM_FULL'
        | 'ROOM_EXPIRED'
        | 'INVALID_ACTION'
        | 'AUTH_FAILED';
      message: string;
    }
  | {
      type: 'room:closed';
      reason: string;
    }
  | {
      type: 'game:striker_moved';
      seat: SeatSide;
      strikerPos: number;
    }
  | {
      type: 'game:aim_preview';
      seat: SeatSide;
      aim: { strikerPos: number; angle: number; power: number } | null;
    }
  | {
      type: 'game:shot_started';
      shotId: string;
      seat: SeatSide;
      strikerPos: number;
      vx: number;
      vy: number;
    }
  | {
      type: 'game:sim_snapshot';
      pieces: CompactPieceSnapshot[];
    }
  | {
      type: 'game:turn_resolved';
      state: RoomPublicState;
    };
