import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerCount, SeatSide } from '../../shared/carromTypes.ts';
import type {
  ClientToServerMessage,
  CompactPieceSnapshot,
  RoomPublicState,
  ServerToClientMessage,
} from '../../shared/multiplayerTypes.ts';

export type ConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING';

export interface MultiplayerEvents {
  onShotStarted?: (msg: {
    shotId: string;
    seat: SeatSide;
    strikerPos: number;
    vx: number;
    vy: number;
  }) => void;
  onSimSnapshot?: (pieces: CompactPieceSnapshot[]) => void;
  onTurnResolved?: (state: RoomPublicState) => void;
  onOpponentStrikerMoved?: (seat: SeatSide, strikerPos: number) => void;
  onOpponentAimPreview?: (
    seat: SeatSide,
    aim: { strikerPos: number; angle: number; power: number } | null
  ) => void;
}

export function useMultiplayerSocket(events: MultiplayerEvents) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('DISCONNECTED');
  const [roomState, setRoomState] = useState<RoomPublicState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const manualCloseRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingQueueRef = useRef<ClientToServerMessage[]>([]);
  const eventsRef = useRef<MultiplayerEvents>(events);
  eventsRef.current = events;

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const connect = useCallback((onOpenMessage?: ClientToServerMessage) => {
    clearReconnectTimer();
    manualCloseRef.current = false;

    if (onOpenMessage) {
      pendingQueueRef.current.push(onOpenMessage);
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      while (pendingQueueRef.current.length > 0) {
        const next = pendingQueueRef.current.shift();
        if (next) wsRef.current.send(JSON.stringify(next));
      }
      return;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.CONNECTING) {
      return;
    }

    setConnectionStatus(roomCodeRef.current ? 'RECONNECTING' : 'CONNECTING');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnectionStatus('CONNECTED');
      setErrorMessage(null);

      if (roomCodeRef.current && tokenRef.current && pendingQueueRef.current.length === 0) {
        ws.send(
          JSON.stringify({
            type: 'room:rejoin',
            roomCode: roomCodeRef.current,
            playerToken: tokenRef.current,
          } satisfies ClientToServerMessage)
        );
      }

      while (pendingQueueRef.current.length > 0) {
        const next = pendingQueueRef.current.shift();
        if (next) ws.send(JSON.stringify(next));
      }
    };

    ws.onmessage = (event) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerToClientMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'room:joined':
          tokenRef.current = msg.playerToken;
          roomCodeRef.current = msg.state.roomCode;
          setErrorMessage(null);
          setRoomState(msg.state);
          break;
        case 'room:state':
          setRoomState(msg.state);
          break;
        case 'room:error':
          setErrorMessage(msg.message);
          if (msg.code === 'ROOM_EXPIRED' || msg.code === 'AUTH_FAILED') {
            roomCodeRef.current = null;
            tokenRef.current = null;
            setRoomState(null);
          }
          break;
        case 'room:closed':
          roomCodeRef.current = null;
          tokenRef.current = null;
          setRoomState(null);
          setErrorMessage(msg.reason);
          break;
        case 'game:striker_moved':
          eventsRef.current.onOpponentStrikerMoved?.(msg.seat, msg.strikerPos);
          break;
        case 'game:aim_preview':
          eventsRef.current.onOpponentAimPreview?.(msg.seat, msg.aim);
          break;
        case 'game:shot_started':
          eventsRef.current.onShotStarted?.({
            shotId: msg.shotId,
            seat: msg.seat,
            strikerPos: msg.strikerPos,
            vx: msg.vx,
            vy: msg.vy,
          });
          break;
        case 'game:sim_snapshot':
          eventsRef.current.onSimSnapshot?.(msg.pieces);
          break;
        case 'game:turn_resolved':
          setRoomState(msg.state);
          eventsRef.current.onTurnResolved?.(msg.state);
          break;
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      if (manualCloseRef.current) {
        setConnectionStatus('DISCONNECTED');
        return;
      }
      if (roomCodeRef.current && tokenRef.current) {
        setConnectionStatus('RECONNECTING');
        clearReconnectTimer();
        reconnectTimerRef.current = setTimeout(() => {
          connect();
        }, 1500);
      } else {
        setConnectionStatus('DISCONNECTED');
      }
    };

    ws.onerror = () => {};
  }, [clearReconnectTimer]);

  const send = useCallback(
    (msg: ClientToServerMessage) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(msg));
      } else {
        connect(msg);
      }
    },
    [connect]
  );

  const createRoom = useCallback(
    (playerCount: PlayerCount = 2) => {
      setErrorMessage(null);
      roomCodeRef.current = null;
      tokenRef.current = null;
      send({ type: 'room:create', playerCount });
    },
    [send]
  );

  const joinRoom = useCallback(
    (roomCode: string) => {
      setErrorMessage(null);
      roomCodeRef.current = null;
      tokenRef.current = null;
      send({ type: 'room:join', roomCode: roomCode.trim().toUpperCase() });
    },
    [send]
  );

  const leaveRoom = useCallback(() => {
    manualCloseRef.current = true;
    clearReconnectTimer();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:leave' } satisfies ClientToServerMessage));
      wsRef.current.close();
    }
    wsRef.current = null;
    roomCodeRef.current = null;
    tokenRef.current = null;
    pendingQueueRef.current = [];
    setRoomState(null);
    setErrorMessage(null);
    setConnectionStatus('DISCONNECTED');
  }, [clearReconnectTimer]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    return () => {
      manualCloseRef.current = true;
      clearReconnectTimer();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clearReconnectTimer]);

  return {
    connectionStatus,
    roomState,
    errorMessage,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    send,
  };
}
