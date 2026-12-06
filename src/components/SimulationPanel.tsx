import { X } from 'lucide-react';
import type {
  InclinedPlaneSliderState,
  Kinematics1DSliderState,
  LoadedSimulationContext,
  SimulationKind,
} from '../types/mechsim.ts';
import { InclinedPlaneSim } from './InclinedPlaneSim.tsx';
import { Kinematics1DSim } from './Kinematics1DSim.tsx';

interface SimulationPanelProps {
  activeSim: SimulationKind;
  onSelectSim: (sim: SimulationKind) => void;
  simContext: LoadedSimulationContext | null;
  inclinedDrafts: Record<string, InclinedPlaneSliderState>;
  kinematicsDrafts: Record<string, Kinematics1DSliderState>;
  onSaveInclinedDraft: (sourceKey: string, state: InclinedPlaneSliderState) => void;
  onSaveKinematicsDraft: (sourceKey: string, state: Kinematics1DSliderState) => void;
  onClose: () => void;
}

export function SimulationPanel({
  activeSim,
  onSelectSim,
  simContext,
  inclinedDrafts,
  kinematicsDrafts,
  onSaveInclinedDraft,
  onSaveKinematicsDraft,
  onClose,
}: SimulationPanelProps) {
  const inclinedContext =
    simContext && simContext.simKind === 'inclined_plane' ? simContext : null;
  const kinematicsContext =
    simContext && simContext.simKind === 'kinematics_1d' ? simContext : null;

  const inclinedKey = inclinedContext?.sourceKey ?? `${simContext?.activity ?? 'lab'}:manual_inclined`;
  const kinematicsKey =
    kinematicsContext?.sourceKey ?? `${simContext?.activity ?? 'lab'}:manual_kinematics`;

  return (
    <aside
      aria-label="Interactive Physics Simulation"
      className="rounded-2xl bg-[#11192B] border border-slate-800/90 p-4 sm:p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B101B] border border-slate-800/80">
          <button
            type="button"
            onClick={() => onSelectSim('inclined_plane')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSim === 'inclined_plane'
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Inclined Plane
          </button>
          <button
            type="button"
            onClick={() => onSelectSim('kinematics_1d')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSim === 'kinematics_1d'
                ? 'bg-purple-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            1D Kinematics
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close simulation panel"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
          Close
        </button>
      </div>

      {activeSim === 'inclined_plane' ? (
        <InclinedPlaneSim
          simContext={inclinedContext}
          savedDraft={inclinedDrafts[inclinedKey]}
          onSaveDraft={onSaveInclinedDraft}
        />
      ) : (
        <Kinematics1DSim
          simContext={kinematicsContext}
          savedDraft={kinematicsDrafts[kinematicsKey]}
          onSaveDraft={onSaveKinematicsDraft}
        />
      )}
    </aside>
  );
}
