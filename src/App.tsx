import { useCallback, useRef, useState } from 'react';
import type { GameSettings } from '../shared/carromTypes.ts';
import type { MultiplayerEvents } from './hooks/useMultiplayerSocket.ts';
import { useMultiplayerSocket } from './hooks/useMultiplayerSocket.ts';
import { Dashboard } from './components/Dashboard.tsx';
import { MultiplayerLobby } from './components/MultiplayerLobby.tsx';
import { GameView } from './components/GameView.tsx';
import { RulesModal, SettingsModal } from './components/Modals.tsx';
import { soundManager } from './utils/sound.ts';

type Screen = 'DASHBOARD' | 'VS_BOT' | 'MP_LOBBY' | 'MP_GAME';

export default function App() {
  const [screen, setScreen] = useState<Screen>('DASHBOARD');
  const [settings, setSettings] = useState<GameSettings>({
    soundEnabled: true,
    vibrationEnabled: true,
    aimGuideEnabled: true,
  });
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const mpHandlersRef = useRef<MultiplayerEvents>({});

  const registerMultiplayerHandlers = useCallback((handlers: MultiplayerEvents) => {
    mpHandlersRef.current = handlers;
  }, []);

  const {
    connectionStatus,
    roomState,
    errorMessage,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    send,
  } = useMultiplayerSocket({
    onShotStarted: (msg) => mpHandlersRef.current.onShotStarted?.(msg),
    onSimSnapshot: (pieces) => mpHandlersRef.current.onSimSnapshot?.(pieces),
    onTurnResolved: (state) => mpHandlersRef.current.onTurnResolved?.(state),
    onOpponentStrikerMoved: (seat, pos) => mpHandlersRef.current.onOpponentStrikerMoved?.(seat, pos),
    onOpponentAimPreview: (seat, aim) => mpHandlersRef.current.onOpponentAimPreview?.(seat, aim),
  });

  // Automatically enter MP_GAME when room transitions to PLAYING or FINISHED,
  // or return to MP_LOBBY if room was closed/reset
  const effectiveScreen: Screen =
    screen === 'MP_LOBBY' || screen === 'MP_GAME'
      ? roomState && (roomState.status === 'PLAYING' || roomState.status === 'FINISHED')
        ? 'MP_GAME'
        : 'MP_LOBBY'
      : screen;

  const handleExitToDashboard = useCallback(() => {
    if (effectiveScreen === 'MP_LOBBY' || effectiveScreen === 'MP_GAME') {
      leaveRoom();
    }
    setScreen('DASHBOARD');
  }, [effectiveScreen, leaveRoom]);

  return (
    <>
      {effectiveScreen === 'DASHBOARD' && (
        <Dashboard
          onSelectBot={() => {
            soundManager.unlock();
            setScreen('VS_BOT');
          }}
          onSelectMultiplayer={() => {
            soundManager.unlock();
            clearError();
            setScreen('MP_LOBBY');
          }}
          onOpenRules={() => setRulesOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {effectiveScreen === 'MP_LOBBY' && (
        <MultiplayerLobby
          connectionStatus={connectionStatus}
          roomState={roomState}
          errorMessage={errorMessage}
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
          onSetReady={(ready) => send({ type: 'room:ready', ready })}
          onLeave={handleExitToDashboard}
          onClearError={clearError}
        />
      )}

      {effectiveScreen === 'VS_BOT' && (
        <GameView
          mode="bot"
          settings={settings}
          roomState={null}
          connectionStatus="DISCONNECTED"
          onSendMultiplayer={send}
          onExitToDashboard={handleExitToDashboard}
          onOpenRules={() => setRulesOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          registerMultiplayerHandlers={registerMultiplayerHandlers}
        />
      )}

      {effectiveScreen === 'MP_GAME' && roomState && (
        <GameView
          mode="multiplayer"
          settings={settings}
          roomState={roomState}
          connectionStatus={connectionStatus}
          onSendMultiplayer={send}
          onExitToDashboard={handleExitToDashboard}
          onOpenRules={() => setRulesOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          registerMultiplayerHandlers={registerMultiplayerHandlers}
        />
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
