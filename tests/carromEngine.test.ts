import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  COIN_RADIUS,
  PLAY_MAX,
  PLAY_MIN,
  POCKETS,
  getBaselineY,
} from '../shared/carromTypes.ts';
import {
  arePiecesSettled,
  createInitialPieces,
  isStrikerPlacementValid,
  simulateShotToRest,
} from '../shared/carromPhysics.ts';
import {
  createInitialGameState,
  getRemainingCounts,
  resolveTurn,
} from '../shared/carromRules.ts';
import { chooseBotShot } from '../shared/carromBot.ts';

test('Initial board layout has 9 white, 9 black, 1 queen, 1 striker with zero overlaps', () => {
  const pieces = createInitialPieces();
  const white = pieces.filter((p) => p.kind === 'white');
  const black = pieces.filter((p) => p.kind === 'black');
  const queen = pieces.filter((p) => p.kind === 'queen');
  const striker = pieces.filter((p) => p.kind === 'striker');

  assert.equal(white.length, 9);
  assert.equal(black.length, 9);
  assert.equal(queen.length, 1);
  assert.equal(striker.length, 1);
  assert.equal(pieces.length, 20);

  for (let i = 0; i < pieces.length; i++) {
    assert.equal(pieces[i].pocketed, false);
    for (let j = i + 1; j < pieces.length; j++) {
      const dx = pieces[j].x - pieces[i].x;
      const dy = pieces[j].y - pieces[i].y;
      const dist = Math.hypot(dx, dy);
      assert.ok(
        dist >= pieces[i].radius + pieces[j].radius - 0.01,
        `Pieces ${pieces[i].id} and ${pieces[j].id} overlap (dist=${dist})`
      );
    }
  }
});

test('Striker placement enforces baseline bounds and blocks overlaps', () => {
  const state = createInitialGameState();
  assert.equal(isStrikerPlacementValid(state.pieces, 'white', BOARD_CENTER), true);
  assert.equal(isStrikerPlacementValid(state.pieces, 'white', BASELINE_MIN_X - 5), false);
  assert.equal(isStrikerPlacementValid(state.pieces, 'white', BASELINE_MAX_X + 5), false);

  // Place a white piece directly on White's baseline at x = 300
  const piecesWithBlocker = state.pieces.map((p) =>
    p.id === 'w1' ? { ...p, x: 300, y: getBaselineY('white') } : p
  );
  assert.equal(isStrikerPlacementValid(piecesWithBlocker, 'white', 300), false);
  assert.equal(isStrikerPlacementValid(piecesWithBlocker, 'white', 360), true);
});

test('Physics simulation is deterministic, handles wall rebounds, friction, and pocket capture', () => {
  const state = createInitialGameState();
  const sim1 = simulateShotToRest(state.pieces, 'white', BOARD_CENTER, 120, -1450);
  const sim2 = simulateShotToRest(state.pieces, 'white', BOARD_CENTER, 120, -1450);

  assert.equal(arePiecesSettled(sim1.finalPieces), true);
  assert.equal(sim1.ticks, sim2.ticks);
  assert.deepEqual(sim1.finalPieces, sim2.finalPieces);

  // Direct shot of a coin into top-left pocket
  const singleCoinBoard = state.pieces.map((p) => {
    if (p.kind === 'striker') return p;
    if (p.id === 'w1') return { ...p, x: POCKETS[0].x + 60, y: POCKETS[0].y + 60 };
    return { ...p, pocketed: true };
  });

  const targetPocket = POCKETS[0];
  const w1 = singleCoinBoard.find((p) => p.id === 'w1')!;
  const strikerX = w1.x + 80;
  const strikerY = getBaselineY('white');
  const dx = w1.x + (w1.x - targetPocket.x) * 0.1 - strikerX;
  const dy = w1.y + (w1.y - targetPocket.y) * 0.1 - strikerY;
  // Aim directly through w1 toward pocket 0
  const tpDx = targetPocket.x - w1.x;
  const tpDy = targetPocket.y - w1.y;
  const tpLen = Math.hypot(tpDx, tpDy);
  const ghostX = w1.x - (tpDx / tpLen) * (COIN_RADIUS + 22.5);
  const ghostY = w1.y - (tpDy / tpLen) * (COIN_RADIUS + 22.5);
  const aimDx = ghostX - strikerX;
  const aimDy = ghostY - strikerY;
  const aimLen = Math.hypot(aimDx, aimDy);

  const pocketSim = simulateShotToRest(
    singleCoinBoard,
    'white',
    strikerX,
    (aimDx / aimLen) * 950,
    (aimDy / aimLen) * 950
  );
  assert.ok(
    pocketSim.pockets.some((ev) => ev.pieceId === 'w1'),
    'Aimed shot should pocket w1'
  );
  // Striker must stay inside play bounds
  const striker = pocketSim.finalPieces.find((p) => p.kind === 'striker')!;
  assert.ok(striker.x >= PLAY_MIN && striker.x <= PLAY_MAX);
  assert.ok(striker.y >= PLAY_MIN && striker.y <= PLAY_MAX);
});

test('Queen cannot be pocketed mid-match (foul + return to center), and works cleanly on final piece', () => {
  const initial = createInitialGameState(2);

  // 1. Mid-match (9 white pieces still on board): pocketing Queen is a FOUL and returns Queen to center
  const earlyQueenShot = initial.pieces.map((p) =>
    p.id === 'queen' ? { ...p, pocketed: true } : p
  );
  const earlyFoul = resolveTurn(initial, earlyQueenShot, [
    { pieceId: 'queen', kind: 'queen', pocketIndex: 0, order: 1 },
  ]);
  assert.equal(earlyFoul.lastOutcome?.foul, true);
  assert.equal(earlyFoul.queenState, 'on_board');
  assert.equal(earlyFoul.currentTurn, 'black');
  assert.equal(earlyFoul.pieces.find((p) => p.id === 'queen')?.pocketed, false);

  // 2. End-game (only 1 piece left for White: w9): White pockets Queen alone -> pending_cover, keeps turn
  const whiteFinalPieceState = {
    ...initial,
    pieces: initial.pieces.map((p) =>
      p.kind === 'white' && p.id !== 'w9' ? { ...p, pocketed: true } : p
    ),
  };
  const afterQueenOnly = whiteFinalPieceState.pieces.map((p) =>
    p.id === 'queen' ? { ...p, pocketed: true } : p
  );
  const statePending = resolveTurn(whiteFinalPieceState, afterQueenOnly, [
    { pieceId: 'queen', kind: 'queen', pocketIndex: 0, order: 1 },
  ]);
  assert.equal(statePending.lastOutcome?.foul, false);
  assert.equal(statePending.queenState, 'pending_cover');
  assert.equal(statePending.queenHolder, 'white');
  assert.equal(statePending.currentTurn, 'white');

  // 3. White misses on cover shot -> Queen returned to center, turn passes to Black
  const stateReturned = resolveTurn(statePending, statePending.pieces, []);
  assert.equal(stateReturned.queenState, 'on_board');
  assert.equal(stateReturned.queenHolder, null);
  assert.equal(stateReturned.currentTurn, 'black');
  assert.equal(stateReturned.pieces.find((p) => p.id === 'queen')?.pocketed, false);

  // 4. Black (down to final piece b9) pockets Queen + b9 in same shot -> covered and Black wins!
  const blackFinalState = {
    ...stateReturned,
    pieces: stateReturned.pieces.map((p) =>
      p.kind === 'black' && p.id !== 'b9' ? { ...p, pocketed: true } : p
    ),
  };
  const blackCoverPieces = blackFinalState.pieces.map((p) =>
    p.id === 'queen' || p.id === 'b9' ? { ...p, pocketed: true } : p
  );
  const stateCoveredSameShot = resolveTurn(blackFinalState, blackCoverPieces, [
    { pieceId: 'queen', kind: 'queen', pocketIndex: 1, order: 1 },
    { pieceId: 'b9', kind: 'black', pocketIndex: 1, order: 2 },
  ]);
  assert.equal(stateCoveredSameShot.queenState, 'covered');
  assert.equal(stateCoveredSameShot.queenHolder, 'black');
  assert.equal(stateCoveredSameShot.winner, 'black');
  assert.equal(stateCoveredSameShot.phase, 'GAME_OVER');
});

test('Striker foul returns own piece + penalty piece and passes turn; duplicate pocket events deduplicated', () => {
  const initial = createInitialGameState();
  // Give white 2 already pocketed pieces (w1, w2)
  const midGame = {
    ...initial,
    pieces: initial.pieces.map((p) =>
      p.id === 'w1' || p.id === 'w2' ? { ...p, pocketed: true } : p
    ),
  };

  // White pockets w3 AND striker on same shot (plus duplicate event check)
  const postShotPieces = midGame.pieces.map((p) =>
    p.id === 'w3' || p.kind === 'striker' ? { ...p, pocketed: true } : p
  );
  const resolved = resolveTurn(midGame, postShotPieces, [
    { pieceId: 'w3', kind: 'white', pocketIndex: 0, order: 1 },
    { pieceId: 'w3', kind: 'white', pocketIndex: 0, order: 1 }, // duplicate
    { pieceId: 'striker', kind: 'striker', pocketIndex: 1, order: 2 },
  ]);

  assert.equal(resolved.lastOutcome?.foul, true);
  assert.equal(resolved.currentTurn, 'black');
  // Before shot: 7 white remaining. Sunk w3 (6), returned w3 + 1 penalty = 8 white remaining!
  const counts = getRemainingCounts(resolved.pieces);
  assert.equal(counts.white, 8);
});

test('Final-piece edge case prevents winning while Queen is uncovered, and awards win once covered', () => {
  const initial = createInitialGameState();
  // White has only w9 left on board, Queen is still on board
  const nearEnd = {
    ...initial,
    pieces: initial.pieces.map((p) => {
      if (p.kind === 'white' && p.id !== 'w9') return { ...p, pocketed: true };
      return p;
    }),
  };

  // White sinks w9 without Queen covered -> w9 must return, no win!
  const sunkLastWithoutQueen = nearEnd.pieces.map((p) =>
    p.id === 'w9' ? { ...p, pocketed: true } : p
  );
  const blockedWin = resolveTurn(nearEnd, sunkLastWithoutQueen, [
    { pieceId: 'w9', kind: 'white', pocketIndex: 0, order: 1 },
  ]);
  assert.equal(blockedWin.phase, 'AIMING');
  assert.equal(blockedWin.winner, null);
  assert.equal(getRemainingCounts(blockedWin.pieces).white, 1);

  // White sinks Queen AND w9 together -> covers Queen and wins!
  const sunkBoth = nearEnd.pieces.map((p) =>
    p.id === 'w9' || p.id === 'queen' ? { ...p, pocketed: true } : p
  );
  const cleanWin = resolveTurn(nearEnd, sunkBoth, [
    { pieceId: 'queen', kind: 'queen', pocketIndex: 0, order: 1 },
    { pieceId: 'w9', kind: 'white', pocketIndex: 1, order: 2 },
  ]);
  assert.equal(cleanWin.phase, 'GAME_OVER');
  assert.equal(cleanWin.winner, 'white');
  assert.equal(cleanWin.queenState, 'covered');
});

test('Bot selects legal, valid striker positions and obeys physics & rules', () => {
  const initial = createInitialGameState(2);
  const blackTurnState = {
    ...initial,
    currentSeat: 'north' as const,
    currentTurn: 'black' as const,
  };

  const shot = chooseBotShot(blackTurnState, 'black');
  assert.equal(isStrikerPlacementValid(blackTurnState.pieces, 'black', shot.strikerX), true);
  assert.ok(Math.hypot(shot.vx, shot.vy) > 100);

  const sim = simulateShotToRest(
    blackTurnState.pieces,
    'black',
    shot.strikerX,
    shot.vx,
    shot.vy
  );
  const resolved = resolveTurn(blackTurnState, sim.finalPieces, sim.pockets);
  assert.ok(resolved.turnNumber === blackTurnState.turnNumber + 1);
});

test('3-player mode rotates seats south -> east -> north and scores coins + queen correctly', () => {
  const s0 = createInitialGameState(3);
  assert.deepEqual(s0.seats, ['south', 'east', 'north']);
  assert.equal(s0.currentSeat, 'south');

  // South misses -> passes to East
  const s1 = resolveTurn(s0, s0.pieces, []);
  assert.equal(s1.currentSeat, 'east');

  // East pockets a coin -> +1 pt and keeps turn
  const eastPocket = s1.pieces.map((p) => (p.id === 'w1' ? { ...p, pocketed: true } : p));
  const s2 = resolveTurn(s1, eastPocket, [
    { pieceId: 'w1', kind: 'white', pocketIndex: 0, order: 1 },
  ]);
  assert.equal(s2.currentSeat, 'east');
  assert.equal(s2.scores.east, 1);

  // East misses -> passes to North
  const s3 = resolveTurn(s2, s2.pieces, []);
  assert.equal(s3.currentSeat, 'north');
});

test('4-player mode rotates south (White) -> east (Black) -> north (White) -> west (Black)', () => {
  const s0 = createInitialGameState(4);
  assert.deepEqual(s0.seats, ['south', 'east', 'north', 'west']);
  assert.equal(s0.currentSeat, 'south');
  assert.equal(s0.currentTurn, 'white');

  const s1 = resolveTurn(s0, s0.pieces, []);
  assert.equal(s1.currentSeat, 'east');
  assert.equal(s1.currentTurn, 'black');

  const s2 = resolveTurn(s1, s1.pieces, []);
  assert.equal(s2.currentSeat, 'north');
  assert.equal(s2.currentTurn, 'white');

  const s3 = resolveTurn(s2, s2.pieces, []);
  assert.equal(s3.currentSeat, 'west');
  assert.equal(s3.currentTurn, 'black');

  const s4 = resolveTurn(s3, s3.pieces, []);
  assert.equal(s4.currentSeat, 'south');
  assert.equal(s4.currentTurn, 'white');
});
