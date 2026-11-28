import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import {
  FIXED_DT,
  MAX_SHOT_SPEED,
  MAX_SIMULATION_TICKS,
  MIN_SHOT_SPEED,
  getSeatBaselineCoords,
  getSeatLabel,
  getSeatTeamColor,
  getSeatsForCount,
} from './shared/carromTypes.ts';
import type {
  CarromGameState,
  PlayerColor,
  PlayerCount,
  PocketEvent,
  SeatSide,
} from './shared/carromTypes.ts';
import {
  clamp,
  isSeatStrikerPlacementValid,
  stepPhysics,
} from './shared/carromPhysics.ts';
import { createInitialGameState, resolveTurn } from './shared/carromRules.ts';
import type {
  ClientToServerMessage,
  PlayerSlotPublic,
  RoomPublicState,
  RoomStatus,
  ServerToClientMessage,
} from './shared/multiplayerTypes.ts';

const PORT = 3000;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_GRACE_MS = 30_000;
const WAITING_ROOM_TTL_MS = 15 * 60_000;
const FINISHED_ROOM_TTL_MS = 5 * 60_000;
const IDLE_PLAYING_TTL_MS = 20 * 60_000;

interface PlayerSlot {
  seat: SeatSide;
  color: PlayerColor;
  token: string;
  ws: WebSocket | null;
  connected: boolean;
  ready: boolean;
  rematchRequested: boolean;
  disconnectedAt: number | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface Room {
  code: string;
  playerCount: PlayerCount;
  seats: SeatSide[];
  status: RoomStatus;
  createdAt: number;
  lastActivityAt: number;
  slots: Partial<Record<SeatSide, PlayerSlot>>;
  game: CarromGameState;
  processedShotIds: Set<string>;
  simTimer: ReturnType<typeof setInterval> | null;
  simTicks: number;
  simPockets: PocketEvent[];
}

interface SocketSession {
  roomCode: string | null;
  seat: SeatSide | null;
  token: string | null;
  msgCount: number;
  msgWindowStart: number;
}

const rooms = new Map<string, Room>();
const socketSessions = new WeakMap<WebSocket, SocketSession>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_CHARS[bytes[i] % ROOM_CODE_CHARS.length];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Failed to generate unique room code');
}

function generateToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

function safeTokenEquals(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sendToSocket(ws: WebSocket | null, msg: ServerToClientMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(msg));
}

function getAllSlots(room: Room): PlayerSlot[] {
  const list: PlayerSlot[] = [];
  for (const seat of room.seats) {
    const slot = room.slots[seat];
    if (slot) list.push(slot);
  }
  return list;
}

function buildPublicState(room: Room, mySeat: SeatSide): RoomPublicState {
  const players: PlayerSlotPublic[] = [];
  const disconnectDeadlines: Partial<Record<SeatSide, number>> = {};

  for (const seat of room.seats) {
    const slot = room.slots[seat];
    if (!slot) continue;
    players.push({
      seat: slot.seat,
      color: slot.color,
      connected: slot.connected,
      ready: slot.ready,
      rematchRequested: slot.rematchRequested,
      disconnectedAt: slot.disconnectedAt,
    });
    if (!slot.connected && slot.disconnectedAt !== null && room.status === 'PLAYING') {
      disconnectDeadlines[seat] = slot.disconnectedAt + RECONNECT_GRACE_MS;
    }
  }

  return {
    roomCode: room.code,
    playerCount: room.playerCount,
    status: room.status,
    mySeat,
    myColor: getSeatTeamColor(mySeat, room.playerCount),
    players,
    game: room.game,
    reconnectGraceMs: RECONNECT_GRACE_MS,
    disconnectDeadlines,
  };
}

function broadcastRoomState(
  room: Room,
  type: 'room:state' | 'game:turn_resolved' = 'room:state'
): void {
  for (const slot of getAllSlots(room)) {
    if (slot.ws) {
      sendToSocket(slot.ws, {
        type,
        state: buildPublicState(room, slot.seat),
      });
    }
  }
}

function broadcastExcept(room: Room, excludeSeat: SeatSide, msg: ServerToClientMessage): void {
  for (const slot of getAllSlots(room)) {
    if (slot.seat !== excludeSeat && slot.ws) {
      sendToSocket(slot.ws, msg);
    }
  }
}

function broadcastAll(room: Room, msg: ServerToClientMessage): void {
  for (const slot of getAllSlots(room)) {
    if (slot.ws) {
      sendToSocket(slot.ws, msg);
    }
  }
}

function clearRoomTimers(room: Room): void {
  if (room.simTimer) {
    clearInterval(room.simTimer);
    room.simTimer = null;
  }
  for (const slot of getAllSlots(room)) {
    if (slot.disconnectTimer) {
      clearTimeout(slot.disconnectTimer);
      slot.disconnectTimer = null;
    }
  }
}

function destroyRoom(roomCode: string, reason?: string): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  clearRoomTimers(room);
  if (reason) {
    for (const slot of getAllSlots(room)) {
      sendToSocket(slot.ws, { type: 'room:closed', reason });
    }
  }
  rooms.delete(roomCode);
}

function getSlotForSession(room: Room, session: SocketSession): PlayerSlot | null {
  if (!session.seat || !session.token) return null;
  const slot = room.slots[session.seat];
  if (!slot) return null;
  if (!safeTokenEquals(slot.token, session.token)) return null;
  return slot;
}

function finishAbandonment(room: Room, disconnectedSeat: SeatSide): void {
  if (room.status !== 'PLAYING' || room.game.phase === 'GAME_OVER') return;
  clearRoomTimers(room);

  const discLabel = getSeatLabel(disconnectedSeat);
  const discColor = getSeatTeamColor(disconnectedSeat, room.playerCount);

  if (room.playerCount === 2 || room.playerCount === 4) {
    const winnerColor: PlayerColor = discColor === 'white' ? 'black' : 'white';
    const winnerSeat =
      room.seats.find((s) => getSeatTeamColor(s, room.playerCount) === winnerColor) ?? room.seats[0];
    room.status = 'FINISHED';
    room.game = {
      ...room.game,
      phase: 'GAME_OVER',
      winner: winnerColor,
      winnerSeat,
      winReason: `${discLabel} (${discColor}) disconnected (forfeit by abandonment)`,
    };
  } else {
    // 3-player free-for-all: award win to highest-scoring remaining connected player
    const remainingSlots = getAllSlots(room).filter(
      (s) => s.seat !== disconnectedSeat && s.connected
    );
    let bestSeat = remainingSlots[0]?.seat ?? room.seats[0];
    let bestScore = -1;
    for (const s of remainingSlots) {
      const sc = room.game.scores[s.seat] ?? 0;
      if (sc > bestScore) {
        bestScore = sc;
        bestSeat = s.seat;
      }
    }
    room.status = 'FINISHED';
    room.game = {
      ...room.game,
      phase: 'GAME_OVER',
      winner: getSeatTeamColor(bestSeat, 3),
      winnerSeat: bestSeat,
      winReason: `${discLabel} disconnected · ${getSeatLabel(bestSeat)} wins by abandonment`,
    };
  }

  room.lastActivityAt = Date.now();
  broadcastRoomState(room, 'game:turn_resolved');
}

function startAuthoritativeSimulation(room: Room): void {
  if (room.simTimer) {
    clearInterval(room.simTimer);
    room.simTimer = null;
  }

  room.simTicks = 0;
  room.simPockets = [];

  const STEPS_PER_FRAME = 2;
  let frameCounter = 0;

  room.simTimer = setInterval(() => {
    if (room.status !== 'PLAYING' || room.game.phase !== 'SIMULATING') {
      if (room.simTimer) {
        clearInterval(room.simTimer);
        room.simTimer = null;
      }
      return;
    }

    let settled = false;
    for (let s = 0; s < STEPS_PER_FRAME; s++) {
      const res = stepPhysics(room.game.pieces, FIXED_DT, room.simPockets.length);
      if (res.newPockets.length > 0) {
        room.simPockets.push(...res.newPockets);
      }
      room.simTicks += 1;
      if (res.settled || room.simTicks >= MAX_SIMULATION_TICKS) {
        settled = true;
        break;
      }
    }

    frameCounter += 1;

    if (settled) {
      if (room.simTimer) {
        clearInterval(room.simTimer);
        room.simTimer = null;
      }
      for (const p of room.game.pieces) {
        p.vx = 0;
        p.vy = 0;
      }
      room.game = resolveTurn(room.game, room.game.pieces, room.simPockets);
      if (room.game.phase === 'GAME_OVER') {
        room.status = 'FINISHED';
      }
      room.lastActivityAt = Date.now();
      broadcastRoomState(room, 'game:turn_resolved');
      return;
    }

    if (frameCounter % 2 === 0) {
      broadcastAll(room, {
        type: 'game:sim_snapshot',
        pieces: room.game.pieces.map((p) => ({
          id: p.id,
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
          vx: Math.round(p.vx * 100) / 100,
          vy: Math.round(p.vy * 100) / 100,
          pocketed: p.pocketed,
        })),
      });
    }
  }, 1000 / 60);
}

function handleDisconnect(ws: WebSocket): void {
  const session = socketSessions.get(ws);
  if (!session || !session.roomCode || !session.seat) return;

  const room = rooms.get(session.roomCode);
  if (!room) return;

  const slot = getSlotForSession(room, session);
  if (!slot || slot.ws !== ws) return;

  slot.ws = null;
  slot.connected = false;
  slot.disconnectedAt = Date.now();
  room.lastActivityAt = Date.now();

  if (room.status === 'WAITING') {
    if (slot.seat === 'south') {
      destroyRoom(room.code, 'Host closed the room.');
      return;
    } else {
      delete room.slots[slot.seat];
      for (const s of getAllSlots(room)) {
        s.ready = false;
      }
      broadcastRoomState(room);
      return;
    }
  }

  if (room.status === 'PLAYING') {
    if (slot.disconnectTimer) {
      clearTimeout(slot.disconnectTimer);
    }
    slot.disconnectTimer = setTimeout(() => {
      finishAbandonment(room, slot.seat);
    }, RECONNECT_GRACE_MS);

    broadcastRoomState(room);
  } else if (room.status === 'FINISHED') {
    broadcastRoomState(room);
  }
}

function handleMessage(ws: WebSocket, raw: string): void {
  const session = socketSessions.get(ws);
  if (!session) return;

  const now = Date.now();
  if (now - session.msgWindowStart > 1000) {
    session.msgWindowStart = now;
    session.msgCount = 0;
  }
  session.msgCount += 1;
  if (session.msgCount > 90) return;

  let parsed: ClientToServerMessage;
  try {
    parsed = JSON.parse(raw) as ClientToServerMessage;
  } catch {
    return;
  }

  if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
    return;
  }

  switch (parsed.type) {
    case 'room:create': {
      if (session.roomCode) {
        handleDisconnect(ws);
      }

      const rawCount = parsed.playerCount;
      const playerCount: PlayerCount = rawCount === 3 || rawCount === 4 ? rawCount : 2;
      const seats = getSeatsForCount(playerCount);
      const code = generateRoomCode();
      const token = generateToken();
      const hostSeat: SeatSide = seats[0];

      const hostSlot: PlayerSlot = {
        seat: hostSeat,
        color: getSeatTeamColor(hostSeat, playerCount),
        token,
        ws,
        connected: true,
        ready: false,
        rematchRequested: false,
        disconnectedAt: null,
        disconnectTimer: null,
      };

      const room: Room = {
        code,
        playerCount,
        seats,
        status: 'WAITING',
        createdAt: now,
        lastActivityAt: now,
        slots: { [hostSeat]: hostSlot },
        game: createInitialGameState(playerCount),
        processedShotIds: new Set(),
        simTimer: null,
        simTicks: 0,
        simPockets: [],
      };
      rooms.set(code, room);

      session.roomCode = code;
      session.seat = hostSeat;
      session.token = token;

      sendToSocket(ws, {
        type: 'room:joined',
        playerToken: token,
        state: buildPublicState(room, hostSeat),
      });
      return;
    }

    case 'room:join': {
      const code = typeof parsed.roomCode === 'string' ? parsed.roomCode.trim().toUpperCase() : '';
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'INVALID_CODE',
          message: 'Enter a valid 6-character room code.',
        });
        return;
      }

      const room = rooms.get(code);
      if (!room) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'ROOM_NOT_FOUND',
          message: 'Room not found or has expired.',
        });
        return;
      }

      if (room.status !== 'WAITING') {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'ROOM_FULL',
          message: 'This match is already in progress or finished.',
        });
        return;
      }

      const openSeat = room.seats.find((seat) => !room.slots[seat]);
      if (!openSeat) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'ROOM_FULL',
          message: `Room is full (${room.playerCount} players maximum).`,
        });
        return;
      }

      const token = generateToken();
      room.slots[openSeat] = {
        seat: openSeat,
        color: getSeatTeamColor(openSeat, room.playerCount),
        token,
        ws,
        connected: true,
        ready: false,
        rematchRequested: false,
        disconnectedAt: null,
        disconnectTimer: null,
      };
      room.lastActivityAt = now;

      session.roomCode = code;
      session.seat = openSeat;
      session.token = token;

      sendToSocket(ws, {
        type: 'room:joined',
        playerToken: token,
        state: buildPublicState(room, openSeat),
      });
      broadcastRoomState(room);
      return;
    }

    case 'room:rejoin': {
      const code = typeof parsed.roomCode === 'string' ? parsed.roomCode.trim().toUpperCase() : '';
      const token = typeof parsed.playerToken === 'string' ? parsed.playerToken : '';
      const room = rooms.get(code);
      if (!room) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'ROOM_EXPIRED',
          message: 'Match room expired.',
        });
        return;
      }

      let matchedSlot: PlayerSlot | null = null;
      for (const slot of getAllSlots(room)) {
        if (safeTokenEquals(slot.token, token)) {
          matchedSlot = slot;
          break;
        }
      }

      if (!matchedSlot) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'AUTH_FAILED',
          message: 'Session token is no longer valid for this room.',
        });
        return;
      }

      if (matchedSlot.disconnectTimer) {
        clearTimeout(matchedSlot.disconnectTimer);
        matchedSlot.disconnectTimer = null;
      }
      matchedSlot.ws = ws;
      matchedSlot.connected = true;
      matchedSlot.disconnectedAt = null;
      room.lastActivityAt = now;

      session.roomCode = code;
      session.seat = matchedSlot.seat;
      session.token = token;

      sendToSocket(ws, {
        type: 'room:joined',
        playerToken: token,
        state: buildPublicState(room, matchedSlot.seat),
      });
      broadcastRoomState(room);
      return;
    }

    case 'room:ready': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'WAITING') return;
      const slot = getSlotForSession(room, session);
      if (!slot) return;

      slot.ready = Boolean(parsed.ready);
      room.lastActivityAt = now;

      const slots = getAllSlots(room);
      const allFilled = slots.length === room.playerCount;
      const allReady = allFilled && slots.every((s) => s.ready && s.connected);

      if (allReady) {
        room.status = 'PLAYING';
        room.game = createInitialGameState(room.playerCount);
        room.processedShotIds.clear();
        for (const s of slots) {
          s.rematchRequested = false;
        }
      }
      broadcastRoomState(room);
      return;
    }

    case 'room:leave': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room) return;
      const slot = getSlotForSession(room, session);
      if (!slot) return;

      session.roomCode = null;
      session.seat = null;
      session.token = null;

      if (room.status === 'WAITING') {
        if (slot.seat === 'south') {
          destroyRoom(room.code, 'Host left the room.');
        } else {
          delete room.slots[slot.seat];
          for (const s of getAllSlots(room)) {
            s.ready = false;
          }
          broadcastRoomState(room);
        }
      } else if (room.status === 'PLAYING') {
        finishAbandonment(room, slot.seat);
      } else if (room.status === 'FINISHED') {
        destroyRoom(room.code, `${getSeatLabel(slot.seat)} returned to dashboard.`);
      }
      return;
    }

    case 'game:move_striker': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'PLAYING' || room.game.phase !== 'AIMING') return;
      const slot = getSlotForSession(room, session);
      if (!slot || slot.seat !== room.game.currentSeat) return;

      const pos = parsed.strikerPos;
      if (typeof pos !== 'number' || !Number.isFinite(pos)) return;
      if (!isSeatStrikerPlacementValid(room.game.pieces, slot.seat, pos)) return;

      const coords = getSeatBaselineCoords(slot.seat, pos);
      room.game.strikerPos = pos;
      room.game.strikerX = coords.x;
      room.game.strikerY = coords.y;

      const striker = room.game.pieces.find((p) => p.kind === 'striker');
      if (striker) {
        striker.x = coords.x;
        striker.y = coords.y;
      }
      room.lastActivityAt = now;

      broadcastExcept(room, slot.seat, {
        type: 'game:striker_moved',
        seat: slot.seat,
        strikerPos: pos,
      });
      return;
    }

    case 'game:aim_preview': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'PLAYING' || room.game.phase !== 'AIMING') return;
      const slot = getSlotForSession(room, session);
      if (!slot || slot.seat !== room.game.currentSeat) return;

      let cleanAim: { strikerPos: number; angle: number; power: number } | null = null;
      if (parsed.aim !== null && typeof parsed.aim === 'object') {
        const { strikerPos, angle, power } = parsed.aim;
        if (
          typeof strikerPos === 'number' &&
          Number.isFinite(strikerPos) &&
          typeof angle === 'number' &&
          Number.isFinite(angle) &&
          typeof power === 'number' &&
          Number.isFinite(power)
        ) {
          cleanAim = {
            strikerPos: clamp(strikerPos, 0, 800),
            angle,
            power: clamp(power, 0, 1),
          };
        }
      }

      broadcastExcept(room, slot.seat, {
        type: 'game:aim_preview',
        seat: slot.seat,
        aim: cleanAim,
      });
      return;
    }

    case 'game:shoot': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'PLAYING') return;
      const slot = getSlotForSession(room, session);
      if (!slot) return;

      if (room.game.phase !== 'AIMING' || room.game.currentSeat !== slot.seat) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'INVALID_ACTION',
          message: 'Cannot shoot right now.',
        });
        return;
      }

      const { shotId, strikerPos, vx, vy } = parsed;
      if (
        typeof shotId !== 'string' ||
        shotId.length < 4 ||
        shotId.length > 64 ||
        typeof strikerPos !== 'number' ||
        !Number.isFinite(strikerPos) ||
        typeof vx !== 'number' ||
        !Number.isFinite(vx) ||
        typeof vy !== 'number' ||
        !Number.isFinite(vy)
      ) {
        return;
      }

      if (room.processedShotIds.has(shotId)) return;

      if (!isSeatStrikerPlacementValid(room.game.pieces, slot.seat, strikerPos)) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'INVALID_ACTION',
          message: 'Striker placement is invalid.',
        });
        return;
      }

      const speed = Math.hypot(vx, vy);
      if (speed < MIN_SHOT_SPEED - 1 || speed > MAX_SHOT_SPEED + 2) {
        sendToSocket(ws, {
          type: 'room:error',
          code: 'INVALID_ACTION',
          message: 'Shot power out of legal bounds.',
        });
        return;
      }

      const clampedSpeed = clamp(speed, MIN_SHOT_SPEED, MAX_SHOT_SPEED);
      const scale = clampedSpeed / speed;
      const cleanVx = vx * scale;
      const cleanVy = vy * scale;
      const coords = getSeatBaselineCoords(slot.seat, strikerPos);

      room.processedShotIds.add(shotId);
      room.game.phase = 'SIMULATING';
      room.game.strikerPos = strikerPos;
      room.game.strikerX = coords.x;
      room.game.strikerY = coords.y;
      room.lastActivityAt = now;

      const striker = room.game.pieces.find((p) => p.kind === 'striker');
      if (striker) {
        striker.pocketed = false;
        striker.x = coords.x;
        striker.y = coords.y;
        striker.vx = cleanVx;
        striker.vy = cleanVy;
      }

      broadcastAll(room, {
        type: 'game:shot_started',
        shotId,
        seat: slot.seat,
        strikerPos,
        vx: cleanVx,
        vy: cleanVy,
      });

      startAuthoritativeSimulation(room);
      return;
    }

    case 'game:rematch_vote': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'FINISHED') return;
      const slot = getSlotForSession(room, session);
      if (!slot) return;

      if (!parsed.accept) {
        destroyRoom(room.code, 'Rematch declined.');
        return;
      }

      slot.rematchRequested = true;
      room.lastActivityAt = now;

      const slots = getAllSlots(room);
      const allAgreed =
        slots.length === room.playerCount && slots.every((s) => s.rematchRequested && s.connected);

      if (allAgreed) {
        room.status = 'PLAYING';
        room.game = createInitialGameState(room.playerCount);
        room.processedShotIds.clear();
        for (const s of slots) {
          s.rematchRequested = false;
        }
      }
      broadcastRoomState(room);
      return;
    }
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.status === 'WAITING' && now - room.lastActivityAt > WAITING_ROOM_TTL_MS) {
      destroyRoom(code, 'Room expired due to inactivity.');
    } else if (room.status === 'FINISHED' && now - room.lastActivityAt > FINISHED_ROOM_TTL_MS) {
      destroyRoom(code, 'Match session expired.');
    } else if (room.status === 'PLAYING' && now - room.lastActivityAt > IDLE_PLAYING_TTL_MS) {
      destroyRoom(code, 'Match expired due to inactivity.');
    }
  }
}, 60_000);

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 8192,
  });

  wss.on('connection', (ws) => {
    socketSessions.set(ws, {
      roomCode: null,
      seat: null,
      token: null,
      msgCount: 0,
      msgWindowStart: Date.now(),
    });

    ws.on('message', (data) => {
      handleMessage(ws, data.toString());
    });

    ws.on('close', () => {
      handleDisconnect(ws);
    });

    ws.on('error', () => {
      handleDisconnect(ws);
    });
  });

  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve('dist/index.html'));
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (isProd) {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Carrom server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
