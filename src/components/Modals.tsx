import React from 'react';
import { Volume2, VolumeX, Smartphone, Compass, X } from 'lucide-react';
import type { GameSettings } from '../../shared/carromTypes.ts';

interface SettingsModalProps {
  open: boolean;
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#22160F] border border-[#EBD3AE]/16 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EBD3AE]/10">
          <h2 id="settings-title" className="text-lg font-semibold text-[#F8EFE2]">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#D4BE9E] hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <button
            type="button"
            onClick={() => onChange({ ...settings, soundEnabled: !settings.soundEnabled })}
            className="w-full min-h-[56px] px-4 py-3 rounded-xl bg-[#2C1D14] border border-[#EBD3AE]/10 flex items-center justify-between text-left hover:bg-[#352318] transition-colors"
          >
            <span className="flex items-center gap-3">
              {settings.soundEnabled ? (
                <Volume2 className="w-5 h-5 text-amber-400 shrink-0" />
              ) : (
                <VolumeX className="w-5 h-5 text-[#9C8568] shrink-0" />
              )}
              <span>
                <span className="block text-sm font-medium text-[#F8EFE2]">Sound Effects</span>
                <span className="block text-xs text-[#B69F80]">Wooden impacts & pocket cues</span>
              </span>
            </span>
            <span
              className={`text-xs font-semibold tabular-nums ${
                settings.soundEnabled ? 'text-amber-400' : 'text-[#9C8568]'
              }`}
            >
              {settings.soundEnabled ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChange({ ...settings, vibrationEnabled: !settings.vibrationEnabled })}
            className="w-full min-h-[56px] px-4 py-3 rounded-xl bg-[#2C1D14] border border-[#EBD3AE]/10 flex items-center justify-between text-left hover:bg-[#352318] transition-colors"
          >
            <span className="flex items-center gap-3">
              <Smartphone
                className={`w-5 h-5 shrink-0 ${
                  settings.vibrationEnabled ? 'text-amber-400' : 'text-[#9C8568]'
                }`}
              />
              <span>
                <span className="block text-sm font-medium text-[#F8EFE2]">Vibration</span>
                <span className="block text-xs text-[#B69F80]">Haptic feedback on pockets & fouls</span>
              </span>
            </span>
            <span
              className={`text-xs font-semibold tabular-nums ${
                settings.vibrationEnabled ? 'text-amber-400' : 'text-[#9C8568]'
              }`}
            >
              {settings.vibrationEnabled ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChange({ ...settings, aimGuideEnabled: !settings.aimGuideEnabled })}
            className="w-full min-h-[56px] px-4 py-3 rounded-xl bg-[#2C1D14] border border-[#EBD3AE]/10 flex items-center justify-between text-left hover:bg-[#352318] transition-colors"
          >
            <span className="flex items-center gap-3">
              <Compass
                className={`w-5 h-5 shrink-0 ${
                  settings.aimGuideEnabled ? 'text-amber-400' : 'text-[#9C8568]'
                }`}
              />
              <span>
                <span className="block text-sm font-medium text-[#F8EFE2]">Trajectory Guide</span>
                <span className="block text-xs text-[#B69F80]">Aim line & collision preview</span>
              </span>
            </span>
            <span
              className={`text-xs font-semibold tabular-nums ${
                settings.aimGuideEnabled ? 'text-amber-400' : 'text-[#9C8568]'
              }`}
            >
              {settings.aimGuideEnabled ? 'On' : 'Off'}
            </span>
          </button>
        </div>

        <div className="px-5 pb-5">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-xl bg-amber-600 hover:bg-amber-500 text-[#1A0F09] font-semibold text-sm transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-title"
    >
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-2xl bg-[#22160F] border border-[#EBD3AE]/16 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EBD3AE]/10 shrink-0">
          <h2 id="rules-title" className="text-lg font-semibold text-[#F8EFE2]">
            Classic Carrom Rules
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#D4BE9E] hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-sm leading-relaxed text-[#DFCEB5]">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-amber-400">Board Setup & Modes</h3>
            <p>
              Standard 19-piece rack: 9 White pieces, 9 Black pieces, and 1 Red Queen. Each player
              sits on one side of the board and shoots from their own baseline.
            </p>
            <ul className="space-y-1 list-disc pl-4">
              <li>
                <strong className="text-[#F8EFE2]">2 Players (1v1):</strong> South plays White,
                North plays Black. Clear all 9 of your pieces after the Queen is covered to win.
              </li>
              <li>
                <strong className="text-[#F8EFE2]">3 Players (Points):</strong> Any coin pocketed
                scores +1 point, and a covered Queen scores +3 points. Highest score after all
                pieces clear wins.
              </li>
              <li>
                <strong className="text-[#F8EFE2]">4 Players (2v2 Teams):</strong> Opposite sides
                team up (South &amp; North play White; East &amp; West play Black), alternating
                counter-clockwise.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-[#EBD3AE]/10">
            <h3 className="text-sm font-semibold text-amber-400">The Red Queen</h3>
            <p>
              The Queen stays protected until you are down to your final piece (or the final coin in
              3-player). Pocketing the Queen earlier in the match is a foul—the Queen (and any own
              piece pocketed on that shot) returns to the center and your turn ends.
            </p>
            <p>
              Once on your final piece, cover the Queen by pocketing your final piece in the same
              shot or on the immediate follow-up cover shot to win.
            </p>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-[#EBD3AE]/10">
            <h3 className="text-sm font-semibold text-amber-400">Fouls & Penalties</h3>
            <ul className="space-y-1.5 list-disc pl-4">
              <li>
                <strong className="text-[#F8EFE2]">Striker Pocketed:</strong> Foul. Your turn ends,
                any eligible piece pocketed on that shot plus 1 previously pocketed piece (or 1
                point in 3-player) is returned to the center, and any uncovered Queen returns.
              </li>
              <li>
                <strong className="text-[#F8EFE2]">Final Piece Guard:</strong> The final piece on
                the board cannot be cleared while the Queen is still uncovered on the board.
              </li>
            </ul>
          </section>
        </div>

        <div className="px-5 py-4 border-t border-[#EBD3AE]/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-xl bg-amber-600 hover:bg-amber-500 text-[#1A0F09] font-semibold text-sm transition-colors"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
