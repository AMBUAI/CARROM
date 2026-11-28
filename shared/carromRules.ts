import {
  BOARD_CENTER,
  getSeatBaselineCoords,
  getSeatLabel,
  getSeatTeamColor,
  getSeatsForCount,
} from './carromTypes.ts';
import type {
  BoardPiece,
  CarromGameState,
  PieceKind,
  PlayerColor,
  PlayerCount,
  PocketEvent,
  SeatSide,
  TurnOutcome,
} from './carromTypes.ts';
import {
  clonePieces,
  createInitialPieces,
  findNearestValidSeatStrikerPos,
  findReturnSpotNearCenter,
} from './carromPhysics.ts';

export function getOpponentColor(player: PlayerColor): PlayerColor {
  return player === 'white' ? 'black' : 'white';
}

export function getRemainingCounts(pieces: readonly BoardPiece[]): {
  white: number;
  black: number;
  queenOnBoard: boolean;
} {
  let white = 0;
  let black = 0;
  let queenOnBoard = false;

  for (const p of pieces) {
    if (p.pocketed) continue;
    if (p.kind === 'white') white += 1;
    else if (p.kind === 'black') black += 1;
    else if (p.kind === 'queen') queenOnBoard = true;
  }

  return { white, black, queenOnBoard };
}

export function createInitialGameState(playerCount: PlayerCount = 2): CarromGameState {
  const seats = getSeatsForCount(playerCount);
  const firstSeat = seats[0];
  const pieces = createInitialPieces();
  const strikerPos = findNearestValidSeatStrikerPos(pieces, firstSeat, BOARD_CENTER);
  const coords = getSeatBaselineCoords(firstSeat, strikerPos);
  const striker = pieces.find((p) => p.kind === 'striker');
  if (striker) {
    striker.x = coords.x;
    striker.y = coords.y;
    striker.pocketed = false;
  }

  return {
    playerCount,
    seats,
    pieces,
    currentSeat: firstSeat,
    currentTurn: getSeatTeamColor(firstSeat, playerCount),
    phase: 'AIMING',
    queenState: 'on_board',
    queenHolder: null,
    queenHolderSeat: null,
    scores: { south: 0, east: 0, north: 0, west: 0 },
    strikerPos,
    strikerX: coords.x,
    strikerY: coords.y,
    turnNumber: 1,
    winner: null,
    winnerSeat: null,
    winReason: null,
    lastOutcome: null,
  };
}

function getNextSeat(seats: readonly SeatSide[], currentSeat: SeatSide): SeatSide {
  const idx = seats.indexOf(currentSeat);
  if (idx === -1) return seats[0];
  return seats[(idx + 1) % seats.length];
}

function returnOnePieceToCenter(pieces: BoardPiece[], kind: PieceKind): boolean {
  const target = pieces.find((p) => p.kind === kind && p.pocketed);
  if (!target) return false;
  const spot = findReturnSpotNearCenter(pieces);
  target.pocketed = false;
  target.x = spot.x;
  target.y = spot.y;
  target.vx = 0;
  target.vy = 0;
  return true;
}

function returnOneColorCoinToCenter(
  pieces: BoardPiece[],
  preferredKinds: readonly ('white' | 'black')[]
): ('white' | 'black') | null {
  for (const kind of preferredKinds) {
    if (returnOnePieceToCenter(pieces, kind)) {
      return kind;
    }
  }
  return null;
}

function resolveThreePlayerTurn(
  prevState: CarromGameState,
  pieces: BoardPiece[],
  pockets: PocketEvent[]
): CarromGameState {
  const shooterSeat = prevState.currentSeat;
  const nextInOrder = getNextSeat(prevState.seats, shooterSeat);
  const scores: Record<SeatSide, number> = { ...prevState.scores };

  const strikerPocketed = pockets.some((ev) => ev.kind === 'striker');
  const queenPocketedThisTurn = pockets.some((ev) => ev.kind === 'queen');
  const coinEvents = pockets.filter((ev) => ev.kind === 'white' || ev.kind === 'black');
  const pocketedThisTurn: PieceKind[] = pockets
    .filter((ev) => ev.kind !== 'striker')
    .map((ev) => ev.kind);

  const returnedPieces: PieceKind[] = [];
  let queenState = prevState.queenState;
  let queenHolder = prevState.queenHolder;
  let queenHolderSeat = prevState.queenHolderSeat;
  let queenAction: TurnOutcome['queenAction'] = 'none';
  let foul = false;
  let foulReason: string | null = null;
  let nextSeat: SeatSide = nextInOrder;
  let statusMessage = '';

  const seatName = getSeatLabel(shooterSeat);

  const countsAfterShot = getRemainingCounts(pieces);
  const totalCoinsAfter = countsAfterShot.white + countsAfterShot.black;
  const totalCoinsBefore = totalCoinsAfter + coinEvents.length;
  const isQueenEligible =
    queenPocketedThisTurn && (totalCoinsBefore <= 1 || totalCoinsAfter === 0);

  if (strikerPocketed) {
    foul = true;
    foulReason = 'Striker pocketed';
    nextSeat = nextInOrder;

    if (queenPocketedThisTurn || queenState === 'pending_cover') {
      if (returnOnePieceToCenter(pieces, 'queen')) {
        returnedPieces.push('queen');
      }
      queenState = 'on_board';
      queenHolder = null;
      queenHolderSeat = null;
      queenAction = 'returned';
    }

    // Return any coins sunk on the foul shot
    for (const ev of coinEvents) {
      if (ev.kind === 'white' || ev.kind === 'black') {
        if (returnOnePieceToCenter(pieces, ev.kind)) {
          returnedPieces.push(ev.kind);
        }
      }
    }

    // Plus 1 penalty coin if shooter has scored points
    if (scores[shooterSeat] > 0) {
      const returnedPenalty = returnOneColorCoinToCenter(pieces, ['white', 'black']);
      if (returnedPenalty) {
        returnedPieces.push(returnedPenalty);
        scores[shooterSeat] = Math.max(0, scores[shooterSeat] - 1);
      }
    }

    statusMessage = `Foul by ${seatName}: Striker pocketed · Turn passes`;
  } else if (queenPocketedThisTurn && queenState === 'on_board' && !isQueenEligible) {
    // Early-Queen foul: Queen cannot be pocketed in the middle of the match
    foul = true;
    foulReason = 'Queen can only be pocketed on the final coin';
    if (returnOnePieceToCenter(pieces, 'queen')) {
      returnedPieces.push('queen');
    }
    for (const ev of coinEvents) {
      if (ev.kind === 'white' || ev.kind === 'black') {
        if (returnOnePieceToCenter(pieces, ev.kind)) {
          returnedPieces.push(ev.kind);
        }
      }
    }
    queenState = 'on_board';
    queenHolder = null;
    queenHolderSeat = null;
    queenAction = 'returned';
    nextSeat = nextInOrder;
    statusMessage = `Foul by ${seatName}: Queen pocketed early · Returned to center`;
  } else if (queenState === 'pending_cover') {
    if (coinEvents.length > 0) {
      queenState = 'covered';
      queenHolder = getSeatTeamColor(shooterSeat, 3);
      queenHolderSeat = shooterSeat;
      queenAction = 'covered';
      scores[shooterSeat] += 3 + coinEvents.length;
      nextSeat = shooterSeat;
      statusMessage = `${seatName} covered the Queen (+3 pts)!`;
    } else {
      if (returnOnePieceToCenter(pieces, 'queen')) {
        returnedPieces.push('queen');
      }
      queenState = 'on_board';
      queenHolder = null;
      queenHolderSeat = null;
      queenAction = 'returned';
      nextSeat = nextInOrder;
      statusMessage = `${seatName} missed Queen cover · Queen returned`;
    }
  } else if (queenPocketedThisTurn && queenState === 'on_board') {
    if (coinEvents.length > 0) {
      queenState = 'covered';
      queenHolder = getSeatTeamColor(shooterSeat, 3);
      queenHolderSeat = shooterSeat;
      queenAction = 'covered';
      scores[shooterSeat] += 3 + coinEvents.length;
      nextSeat = shooterSeat;
      statusMessage = `${seatName} pocketed & covered the Queen!`;
    } else {
      const remainingBeforeFinish = getRemainingCounts(pieces);
      if (remainingBeforeFinish.white === 0 && remainingBeforeFinish.black === 0) {
        if (returnOnePieceToCenter(pieces, 'queen')) {
          returnedPieces.push('queen');
        }
        queenState = 'on_board';
        queenHolder = null;
        queenHolderSeat = null;
        nextSeat = nextInOrder;
      } else {
        queenState = 'pending_cover';
        queenHolder = getSeatTeamColor(shooterSeat, 3);
        queenHolderSeat = shooterSeat;
        queenAction = 'pending_cover';
        nextSeat = shooterSeat;
        statusMessage = `${seatName} pocketed the Queen · Cover on next shot`;
      }
    }
  } else {
    const counts = getRemainingCounts(pieces);
    if (counts.white === 0 && counts.black === 0 && queenState !== 'covered') {
      foul = true;
      foulReason = 'Queen must be covered before clearing the last piece';
      const lastCoinKind = coinEvents[0]?.kind === 'black' ? 'black' : 'white';
      if (returnOnePieceToCenter(pieces, lastCoinKind)) {
        returnedPieces.push(lastCoinKind);
      }
      const awarded = Math.max(0, coinEvents.length - 1);
      scores[shooterSeat] += awarded;
      nextSeat = nextInOrder;
      statusMessage = 'Final piece returned · Queen is still on board';
    } else if (coinEvents.length > 0) {
      scores[shooterSeat] += coinEvents.length;
      nextSeat = shooterSeat;
      statusMessage = `${seatName} scored +${coinEvents.length} · Extra turn`;
    } else {
      nextSeat = nextInOrder;
      statusMessage = `Turn passes to ${getSeatLabel(nextSeat)}`;
    }
  }

  const finalCounts = getRemainingCounts(pieces);
  let winnerSeat: SeatSide | null = null;
  let winnerColor: PlayerColor | null = null;
  let winReason: string | null = null;

  if (finalCounts.white === 0 && finalCounts.black === 0 && queenState === 'covered') {
    let bestSeat = prevState.seats[0];
    let bestScore = -1;
    for (const s of prevState.seats) {
      const sc = scores[s];
      if (sc > bestScore) {
        bestScore = sc;
        bestSeat = s;
      } else if (sc === bestScore && s === queenHolderSeat) {
        bestSeat = s;
      }
    }
    winnerSeat = bestSeat;
    winnerColor = getSeatTeamColor(bestSeat, 3);
    winReason = `${getSeatLabel(bestSeat)} won with ${scores[bestSeat]} points`;
  }

  const phase = winnerSeat ? 'GAME_OVER' : 'AIMING';
  const nextPos = findNearestValidSeatStrikerPos(pieces, nextSeat, BOARD_CENTER);
  const nextCoords = getSeatBaselineCoords(nextSeat, nextPos);

  const striker = pieces.find((p) => p.kind === 'striker');
  if (striker) {
    striker.pocketed = false;
    striker.x = nextCoords.x;
    striker.y = nextCoords.y;
    striker.vx = 0;
    striker.vy = 0;
  }

  if (winnerSeat) {
    statusMessage = `${getSeatLabel(winnerSeat)} wins the match!`;
  }

  const outcome: TurnOutcome = {
    turnNumber: prevState.turnNumber,
    shooterSeat,
    shooterColor: 'any',
    nextSeat,
    pocketedThisTurn,
    returnedPieces,
    foul,
    foulReason,
    queenAction,
    winnerSeat,
    winnerColor,
    winReason,
    statusMessage,
  };

  return {
    ...prevState,
    pieces,
    currentSeat: nextSeat,
    currentTurn: getSeatTeamColor(nextSeat, 3),
    phase,
    queenState,
    queenHolder,
    queenHolderSeat,
    scores,
    strikerPos: nextPos,
    strikerX: nextCoords.x,
    strikerY: nextCoords.y,
    turnNumber: prevState.turnNumber + 1,
    winner: winnerColor,
    winnerSeat,
    winReason,
    lastOutcome: outcome,
  };
}

export function resolveTurn(
  prevState: CarromGameState,
  rawFinalPieces: readonly BoardPiece[],
  rawPockets: readonly PocketEvent[]
): CarromGameState {
  const pieces = clonePieces(rawFinalPieces);

  // Deduplicate pocket events by pieceId
  const seenIds = new Set<string>();
  const pockets: PocketEvent[] = [];
  for (const ev of rawPockets) {
    if (seenIds.has(ev.pieceId)) continue;
    seenIds.add(ev.pieceId);
    pockets.push(ev);
  }

  if (prevState.playerCount === 3) {
    return resolveThreePlayerTurn(prevState, pieces, pockets);
  }

  // 2-Player (1v1) and 4-Player (2v2 Teams) share exact color-team rules
  const shooterSeat = prevState.currentSeat;
  const shooter = getSeatTeamColor(shooterSeat, prevState.playerCount);
  const opponent = getOpponentColor(shooter);
  const nextInOrder = getNextSeat(prevState.seats, shooterSeat);

  const strikerPocketed = pockets.some((ev) => ev.kind === 'striker');
  const queenPocketedThisTurn = pockets.some((ev) => ev.kind === 'queen');
  const ownPocketedEvents = pockets.filter((ev) => ev.kind === shooter);
  const oppPocketedEvents = pockets.filter((ev) => ev.kind === opponent);

  const pocketedThisTurn: PieceKind[] = pockets
    .filter((ev) => ev.kind !== 'striker')
    .map((ev) => ev.kind);

  const returnedPieces: PieceKind[] = [];
  let queenState = prevState.queenState;
  let queenHolder = prevState.queenHolder;
  let queenHolderSeat = prevState.queenHolderSeat;
  let queenAction: TurnOutcome['queenAction'] = 'none';
  let foul = false;
  let foulReason: string | null = null;
  let nextSeat: SeatSide = nextInOrder;
  let statusMessage = '';

  const teamLabel = shooter === 'white' ? 'White' : 'Black';

  const countsAfterShot = getRemainingCounts(pieces);
  const ownRemainingAfter =
    shooter === 'white' ? countsAfterShot.white : countsAfterShot.black;
  const ownRemainingBefore = ownRemainingAfter + ownPocketedEvents.length;
  const isQueenEligible =
    queenPocketedThisTurn && (ownRemainingBefore <= 1 || ownRemainingAfter === 0);

  if (strikerPocketed) {
    foul = true;
    foulReason = 'Striker pocketed';
    nextSeat = nextInOrder;

    if (queenPocketedThisTurn || queenState === 'pending_cover') {
      if (returnOnePieceToCenter(pieces, 'queen')) {
        returnedPieces.push('queen');
      }
      queenState = 'on_board';
      queenHolder = null;
      queenHolderSeat = null;
      queenAction = 'returned';
    }

    const totalPocketedOwn = pieces.filter((p) => p.kind === shooter && p.pocketed).length;
    const returnsNeeded = Math.min(totalPocketedOwn, ownPocketedEvents.length + 1);
    for (let i = 0; i < returnsNeeded; i++) {
      if (returnOnePieceToCenter(pieces, shooter)) {
        returnedPieces.push(shooter);
      }
    }

    const countsAfterFoul = getRemainingCounts(pieces);
    if (
      (opponent === 'white' ? countsAfterFoul.white === 0 : countsAfterFoul.black === 0) &&
      queenState !== 'covered'
    ) {
      if (returnOnePieceToCenter(pieces, opponent)) {
        returnedPieces.push(opponent);
      }
    }

    statusMessage =
      returnsNeeded > 0
        ? `Foul: Striker pocketed · ${returnsNeeded} ${shooter} piece${returnsNeeded > 1 ? 's' : ''} returned`
        : 'Foul: Striker pocketed · Turn passes';
  } else if (queenPocketedThisTurn && queenState === 'on_board' && !isQueenEligible) {
    // Early-Queen foul: Queen cannot be pocketed before final piece
    foul = true;
    foulReason = 'Queen cannot be pocketed before your final piece';
    nextSeat = nextInOrder;

    if (returnOnePieceToCenter(pieces, 'queen')) {
      returnedPieces.push('queen');
    }
    for (let i = 0; i < ownPocketedEvents.length; i++) {
      if (returnOnePieceToCenter(pieces, shooter)) {
        returnedPieces.push(shooter);
      }
    }

    queenState = 'on_board';
    queenHolder = null;
    queenHolderSeat = null;
    queenAction = 'returned';

    const countsAfterFoul = getRemainingCounts(pieces);
    if (opponent === 'white' ? countsAfterFoul.white === 0 : countsAfterFoul.black === 0) {
      if (returnOnePieceToCenter(pieces, opponent)) {
        returnedPieces.push(opponent);
      }
    }

    statusMessage = `Foul: Queen pocketed early · Returned to center`;
  } else if (queenState === 'pending_cover') {
    if (ownPocketedEvents.length > 0) {
      queenState = 'covered';
      queenHolder = shooter;
      queenHolderSeat = shooterSeat;
      queenAction = 'covered';
      nextSeat = shooterSeat;
      statusMessage = `${teamLabel} covered the Queen!`;
    } else {
      if (returnOnePieceToCenter(pieces, 'queen')) {
        returnedPieces.push('queen');
      }
      queenState = 'on_board';
      queenHolder = null;
      queenHolderSeat = null;
      queenAction = 'returned';
      nextSeat = nextInOrder;
      statusMessage = 'Queen not covered · Returned to center';

      const counts = getRemainingCounts(pieces);
      if ((opponent === 'white' ? counts.white : counts.black) === 0) {
        if (returnOnePieceToCenter(pieces, opponent)) {
          returnedPieces.push(opponent);
        }
      }
    }
  } else if (queenPocketedThisTurn && queenState === 'on_board') {
    if (ownPocketedEvents.length > 0) {
      queenState = 'covered';
      queenHolder = shooter;
      queenHolderSeat = shooterSeat;
      queenAction = 'covered';
      nextSeat = shooterSeat;
      statusMessage = `${teamLabel} pocketed and covered the Queen!`;
    } else {
      queenState = 'pending_cover';
      queenHolder = shooter;
      queenHolderSeat = shooterSeat;
      queenAction = 'pending_cover';
      nextSeat = shooterSeat;
      statusMessage = `Queen pocketed · ${teamLabel} must cover next shot`;

      const counts = getRemainingCounts(pieces);
      if ((opponent === 'white' ? counts.white : counts.black) === 0) {
        if (returnOnePieceToCenter(pieces, opponent)) {
          returnedPieces.push(opponent);
        }
      }
    }
  } else {
    const countsBeforeFinalGuard = getRemainingCounts(pieces);
    const shooterRemaining =
      shooter === 'white' ? countsBeforeFinalGuard.white : countsBeforeFinalGuard.black;
    const oppRemaining =
      opponent === 'white' ? countsBeforeFinalGuard.white : countsBeforeFinalGuard.black;

    if (shooterRemaining === 0 && queenState !== 'covered') {
      foul = true;
      foulReason = 'Queen must be covered before pocketing your final piece';
      const returnCount = Math.max(1, ownPocketedEvents.length);
      for (let i = 0; i < returnCount; i++) {
        if (returnOnePieceToCenter(pieces, shooter)) {
          returnedPieces.push(shooter);
        }
      }
      nextSeat = nextInOrder;
      statusMessage = 'Foul: Final piece returned (Queen still on board)';
    } else if (ownPocketedEvents.length > 0) {
      nextSeat = shooterSeat;
      statusMessage = `${teamLabel} pocketed ${ownPocketedEvents.length} piece${ownPocketedEvents.length > 1 ? 's' : ''} · Extra turn`;
    } else if (oppPocketedEvents.length > 0) {
      if (oppRemaining === 0 && queenState !== 'covered') {
        if (returnOnePieceToCenter(pieces, opponent)) {
          returnedPieces.push(opponent);
        }
      }
      nextSeat = nextInOrder;
      statusMessage = `Opponent piece pocketed · Turn passes`;
    } else {
      nextSeat = nextInOrder;
      const nextColor = getSeatTeamColor(nextSeat, prevState.playerCount);
      statusMessage =
        prevState.playerCount === 4
          ? `Turn passes to ${getSeatLabel(nextSeat)} (${nextColor === 'white' ? 'White' : 'Black'})`
          : `Turn passes to ${nextColor === 'white' ? 'White' : 'Black'}`;
    }
  }

  const finalCounts = getRemainingCounts(pieces);
  let winnerColor: PlayerColor | null = null;
  let winnerSeat: SeatSide | null = null;
  let winReason: string | null = null;

  if (queenState === 'covered') {
    if (finalCounts.white === 0 && finalCounts.black === 0) {
      winnerColor = shooter;
      winnerSeat = shooterSeat;
      winReason = `${teamLabel} cleared all pieces`;
    } else if (finalCounts.white === 0) {
      winnerColor = 'white';
      winnerSeat = prevState.seats.find((s) => getSeatTeamColor(s, prevState.playerCount) === 'white') ?? 'south';
      winReason =
        prevState.playerCount === 4
          ? 'Team White (South & North) pocketed all 9 pieces'
          : 'White pocketed all 9 pieces';
    } else if (finalCounts.black === 0) {
      winnerColor = 'black';
      winnerSeat = prevState.seats.find((s) => getSeatTeamColor(s, prevState.playerCount) === 'black') ?? 'north';
      winReason =
        prevState.playerCount === 4
          ? 'Team Black (East & West) pocketed all 9 pieces'
          : 'Black pocketed all 9 pieces';
    }
  }

  const phase = winnerColor ? 'GAME_OVER' : 'AIMING';
  const nextPos = findNearestValidSeatStrikerPos(pieces, nextSeat, BOARD_CENTER);
  const nextCoords = getSeatBaselineCoords(nextSeat, nextPos);
  const nextTurnColor = getSeatTeamColor(nextSeat, prevState.playerCount);

  const striker = pieces.find((p) => p.kind === 'striker');
  if (striker) {
    striker.pocketed = false;
    striker.x = nextCoords.x;
    striker.y = nextCoords.y;
    striker.vx = 0;
    striker.vy = 0;
  }

  if (winnerColor) {
    statusMessage = `${winnerColor === 'white' ? 'White' : 'Black'} wins the match!`;
  }

  const outcome: TurnOutcome = {
    turnNumber: prevState.turnNumber,
    shooterSeat,
    shooterColor: shooter,
    nextSeat,
    pocketedThisTurn,
    returnedPieces,
    foul,
    foulReason,
    queenAction,
    winnerSeat,
    winnerColor,
    winReason,
    statusMessage,
  };

  return {
    ...prevState,
    pieces,
    currentSeat: nextSeat,
    currentTurn: nextTurnColor,
    phase,
    queenState,
    queenHolder,
    queenHolderSeat,
    strikerPos: nextPos,
    strikerX: nextCoords.x,
    strikerY: nextCoords.y,
    turnNumber: prevState.turnNumber + 1,
    winner: winnerColor,
    winnerSeat,
    winReason,
    lastOutcome: outcome,
  };
}
