import { useEffect, useState } from 'react';
import type {
  ChatMessage,
  InclinedPlaneSliderState,
  Kinematics1DSliderState,
  LoadedSimulationContext,
  PracticeProgress,
  SimulationKind,
  SimulationParams,
  StudyActivity,
  StudyMaterial,
} from './types/mechsim.ts';
import { TutoringWorkspace } from './components/TutoringWorkspace.tsx';
import { SimulationPanel } from './components/SimulationPanel.tsx';
import { StudyMaterialsPanel } from './components/StudyMaterialsPanel.tsx';

type ThreadsByActivity = Record<StudyActivity, ChatMessage[]>;

interface ActivitySimState {
  isOpen: boolean;
  activeSim: SimulationKind;
  context: LoadedSimulationContext | null;
  inclinedDrafts: Record<string, InclinedPlaneSliderState>;
  kinematicsDrafts: Record<string, Kinematics1DSliderState>;
}

type SimStateByActivity = Record<StudyActivity, ActivitySimState>;

function createInitialSimState(): ActivitySimState {
  return {
    isOpen: false,
    activeSim: 'inclined_plane',
    context: null,
    inclinedDrafts: {},
    kinematicsDrafts: {},
  };
}

const INITIAL_SIM_BY_ACTIVITY: SimStateByActivity = {
  homework_help: createInitialSimState(),
  practice_questions: createInitialSimState(),
  learn_concept: createInitialSimState(),
};

const INITIAL_THREADS: ThreadsByActivity = {
  homework_help: [],
  practice_questions: [],
  learn_concept: [],
};

const INITIAL_PROGRESS: PracticeProgress = {
  attempted: 0,
  correct: 0,
  streak: 0,
  currentTopic: 'Inclined Planes & Friction',
  difficulty: 'medium',
};

const SESSION_STORAGE_KEY = 'mechsim_session_v1';

function paramsMatch(
  a: SimulationParams | null | undefined,
  b: SimulationParams | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const keys: Array<keyof SimulationParams> = [
    'massKg',
    'angleDeg',
    'muK',
    'muS',
    'x0',
    'v0',
    'accel',
  ];
  return keys.every((k) => {
    const va = a[k];
    const vb = b[k];
    if (va === undefined && vb === undefined) return true;
    if (va === undefined || vb === undefined) return false;
    return Math.abs(va - vb) < 1e-4;
  });
}

export default function App() {
  const [activity, setActivity] = useState<StudyActivity>('homework_help');
  const [threads, setThreads] = useState<ThreadsByActivity>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { threads?: ThreadsByActivity };
        if (parsed.threads) return parsed.threads;
      }
    } catch {
      // Ignore storage errors
    }
    return INITIAL_THREADS;
  });

  const [practiceProgress, setPracticeProgress] = useState<PracticeProgress>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { practiceProgress?: PracticeProgress };
        if (parsed.practiceProgress) return parsed.practiceProgress;
      }
    } catch {
      // Ignore storage errors
    }
    return INITIAL_PROGRESS;
  });

  const [selectedConceptTopic, setSelectedConceptTopic] = useState<string>('');
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [materialsModalOpen, setMaterialsModalOpen] = useState(false);

  const [simByActivity, setSimByActivity] = useState<SimStateByActivity>(
    INITIAL_SIM_BY_ACTIVITY
  );

  const currentSim = simByActivity[activity];

  useEffect(() => {
    try {
      sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ threads, practiceProgress })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [threads, practiceProgress]);

  const handleAppendMessages = (newMsgs: ChatMessage[]) => {
    setThreads((prev) => ({
      ...prev,
      [activity]: [...prev[activity], ...newMsgs],
    }));
  };

  const handleResetActivityChat = () => {
    setThreads((prev) => ({
      ...prev,
      [activity]: [],
    }));
    setSimByActivity((prev) => ({
      ...prev,
      [activity]: createInitialSimState(),
    }));
    if (activity === 'learn_concept') {
      setSelectedConceptTopic('');
    }
  };

  const handleOpenSimulation = (
    sim: SimulationKind,
    messageId: string,
    params?: SimulationParams | null
  ) => {
    const sourceKey = `${activity}:${messageId}`;
    setSimByActivity((prev) => ({
      ...prev,
      [activity]: {
        ...prev[activity],
        isOpen: true,
        activeSim: sim,
        context: {
          sourceKey,
          activity,
          simKind: sim,
          questionParams: params ? { ...params } : null,
        },
      },
    }));
  };

  const handleInvalidateActivitySim = (
    nextSim?: SimulationKind | null,
    nextParams?: SimulationParams | null
  ) => {
    setSimByActivity((prev) => {
      const cur = prev[activity];
      if (!cur.context && !cur.isOpen) return prev;

      // In Homework Help, keep the currently open problem simulation if the follow-up step matches it
      if (
        nextSim &&
        cur.context &&
        cur.context.simKind === nextSim &&
        paramsMatch(cur.context.questionParams, nextParams)
      ) {
        return prev;
      }

      return {
        ...prev,
        [activity]: {
          ...cur,
          isOpen: false,
          context: null,
        },
      };
    });
  };

  const handleToggleTopBarSim = () => {
    setSimByActivity((prev) => {
      const cur = prev[activity];
      if (cur.isOpen) {
        return {
          ...prev,
          [activity]: { ...cur, isOpen: false },
        };
      }
      return {
        ...prev,
        [activity]: {
          ...cur,
          isOpen: true,
          context: cur.context ?? {
            sourceKey: `${activity}:manual_${cur.activeSim}`,
            activity,
            simKind: cur.activeSim,
            questionParams: null,
          },
        },
      };
    });
  };

  const handleSelectPanelSim = (sim: SimulationKind) => {
    setSimByActivity((prev) => {
      const cur = prev[activity];
      const nextContext: LoadedSimulationContext =
        cur.context && cur.context.simKind === sim
          ? cur.context
          : {
              sourceKey: `${activity}:manual_${sim}`,
              activity,
              simKind: sim,
              questionParams: null,
            };
      return {
        ...prev,
        [activity]: {
          ...cur,
          activeSim: sim,
          context: nextContext,
        },
      };
    });
  };

  const handleSaveInclinedDraft = (
    sourceKey: string,
    state: InclinedPlaneSliderState
  ) => {
    setSimByActivity((prev) => ({
      ...prev,
      [activity]: {
        ...prev[activity],
        inclinedDrafts: {
          ...prev[activity].inclinedDrafts,
          [sourceKey]: state,
        },
      },
    }));
  };

  const handleSaveKinematicsDraft = (
    sourceKey: string,
    state: Kinematics1DSliderState
  ) => {
    setSimByActivity((prev) => ({
      ...prev,
      [activity]: {
        ...prev[activity],
        kinematicsDrafts: {
          ...prev[activity].kinematicsDrafts,
          [sourceKey]: state,
        },
      },
    }));
  };

  const handleAddMaterial = (mat: StudyMaterial) => {
    setMaterials((prev) => [mat, ...prev]);
  };

  const handleToggleMaterial = (id: string) => {
    setMaterials((prev) =>
      prev.map((m) => (m.id === id ? { ...m, active: !m.active } : m))
    );
  };

  const handleRemoveMaterial = (id: string) => {
    setMaterials((prev) => prev.filter((m) => m.id !== id));
  };

  return (
    <div className="min-h-screen bg-[#0B101B] text-slate-100 flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="border-b border-slate-800/90 bg-[#0D1424]/95 backdrop-blur-xs sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActivity('homework_help');
            }}
            className="text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
          >
            MechSim AI
          </a>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav
            aria-label="Study Activities"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActivity('homework_help')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activity === 'homework_help'
                  ? 'border-blue-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Homework Help
            </button>
            <button
              type="button"
              onClick={() => setActivity('practice_questions')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activity === 'practice_questions'
                  ? 'border-blue-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Practice Questions
            </button>
            <button
              type="button"
              onClick={() => setActivity('learn_concept')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activity === 'learn_concept'
                  ? 'border-blue-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Learn a Concept
            </button>
            <button
              type="button"
              onClick={() => setMaterialsModalOpen(true)}
              className="py-1 border-b-2 border-transparent text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Study Materials
            </button>
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleToggleTopBarSim}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {currentSim.isOpen ? 'Hide Simulation' : 'Simulation Lab'}
            </button>
          </div>
        </div>

        {/* Mobile Activity Switcher */}
        <div className="md:hidden border-t border-slate-800/80 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
          <button
            type="button"
            onClick={() => setActivity('homework_help')}
            className={`whitespace-nowrap shrink-0 py-1 ${
              activity === 'homework_help' ? 'text-blue-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Homework Help
          </button>
          <button
            type="button"
            onClick={() => setActivity('practice_questions')}
            className={`whitespace-nowrap shrink-0 py-1 ${
              activity === 'practice_questions' ? 'text-blue-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Practice Questions
          </button>
          <button
            type="button"
            onClick={() => setActivity('learn_concept')}
            className={`whitespace-nowrap shrink-0 py-1 ${
              activity === 'learn_concept' ? 'text-blue-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Learn a Concept
          </button>
          <button
            type="button"
            onClick={() => setMaterialsModalOpen(true)}
            className="whitespace-nowrap shrink-0 py-1 text-slate-400"
          >
            Study Materials
          </button>
        </div>
      </header>

      {/* Main Side-by-Side Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5">
        <div
          className={`grid grid-cols-1 gap-5 items-start ${
            currentSim.isOpen ? 'lg:grid-cols-12' : 'max-w-4xl mx-auto'
          }`}
        >
          <div className={currentSim.isOpen ? 'lg:col-span-6' : 'w-full'}>
            <TutoringWorkspace
              activity={activity}
              messages={threads[activity]}
              onAppendMessages={handleAppendMessages}
              onResetActivityChat={handleResetActivityChat}
              materials={materials}
              onOpenMaterials={() => setMaterialsModalOpen(true)}
              onOpenSimulation={handleOpenSimulation}
              onInvalidateActivitySim={handleInvalidateActivitySim}
              practiceProgress={practiceProgress}
              onUpdatePracticeProgress={setPracticeProgress}
              selectedConceptTopic={selectedConceptTopic}
              onSelectConceptTopic={setSelectedConceptTopic}
            />
          </div>

          {currentSim.isOpen && (
            <div className="lg:col-span-6 lg:sticky lg:top-[84px]">
              <SimulationPanel
                activeSim={currentSim.activeSim}
                onSelectSim={handleSelectPanelSim}
                simContext={currentSim.context}
                inclinedDrafts={currentSim.inclinedDrafts}
                kinematicsDrafts={currentSim.kinematicsDrafts}
                onSaveInclinedDraft={handleSaveInclinedDraft}
                onSaveKinematicsDraft={handleSaveKinematicsDraft}
                onClose={() =>
                  setSimByActivity((prev) => ({
                    ...prev,
                    [activity]: { ...prev[activity], isOpen: false },
                  }))
                }
              />
            </div>
          )}
        </div>
      </main>

      <StudyMaterialsPanel
        isOpen={materialsModalOpen}
        onClose={() => setMaterialsModalOpen(false)}
        materials={materials}
        onAddMaterial={handleAddMaterial}
        onToggleMaterial={handleToggleMaterial}
        onRemoveMaterial={handleRemoveMaterial}
      />
    </div>
  );
}
