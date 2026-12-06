import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Lightbulb,
  SkipForward,
  CheckCircle2,
  PlayCircle,
  Loader2,
  AlertCircle,
  RotateCcw,
  BookOpen,
  Sparkles,
  FileText,
} from 'lucide-react';
import type {
  ChatMessage,
  DifficultyLevel,
  PracticeProgress,
  SimulationKind,
  SimulationParams,
  StudyActivity,
  StudyMaterial,
  TutorAction,
  TutorResponsePayload,
} from '../types/mechsim.ts';
import { MathText } from './MathText.tsx';

const DEFAULT_TOPICS = [
  'Inclined Planes & Friction',
  '1D Constant-Acceleration Kinematics',
  "Newton's Second Law & Free-Body Diagrams",
  'Projectile Motion',
  'Work, Energy & Power',
  'Impulse & Linear Momentum',
  'Circular Motion & Centripetal Force',
];

const CUSTOM_TOPIC_VALUE = '__custom__';

const SAMPLE_HOMEWORK_PROBLEMS = [
  {
    label: 'Inclined Plane Crate',
    prompt:
      'A 12 kg crate is placed on a 28° incline with kinetic friction μk = 0.22. Will it slide from rest, and if so, what is its acceleration down the ramp?',
  },
  {
    label: 'Braking Car (1D Motion)',
    prompt:
      'A car enters a straight tunnel at 24 m/s and decelerates uniformly at -3.0 m/s². How far does it travel before coming to rest?',
  },
];

const SAMPLE_CONCEPT_PROMPTS = [
  {
    label: 'Object on a ramp',
    prompt:
      "I don't get why an object on a tilted ramp sometimes stays still even though gravity is pulling on it.",
  },
  {
    label: 'Choosing the right approach',
    prompt:
      'When I read a motion problem, how do I know whether to use velocity/acceleration equations or forces?',
  },
];

interface TutoringWorkspaceProps {
  activity: StudyActivity;
  messages: ChatMessage[];
  onAppendMessages: (newMessages: ChatMessage[]) => void;
  onResetActivityChat: () => void;
  materials: StudyMaterial[];
  onOpenMaterials: () => void;
  onOpenSimulation: (
    sim: SimulationKind,
    messageId: string,
    params?: SimulationParams | null
  ) => void;
  onInvalidateActivitySim: (
    nextSim?: SimulationKind | null,
    nextParams?: SimulationParams | null
  ) => void;
  practiceProgress: PracticeProgress;
  onUpdatePracticeProgress: (updater: (prev: PracticeProgress) => PracticeProgress) => void;
  selectedConceptTopic: string;
  onSelectConceptTopic: (topic: string) => void;
}

export function TutoringWorkspace({
  activity,
  messages,
  onAppendMessages,
  onResetActivityChat,
  materials,
  onOpenMaterials,
  onOpenSimulation,
  onInvalidateActivitySim,
  practiceProgress,
  onUpdatePracticeProgress,
  selectedConceptTopic,
  onSelectConceptTopic,
}: TutoringWorkspaceProps) {
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const activeMaterials = materials.filter((m) => m.active);
  const uploadedTopics = Array.from(
    new Set(activeMaterials.flatMap((m) => m.topics))
  );

  const practiceTopics = [
    ...(activeMaterials.length > 0 ? ['From Uploaded Study Material'] : []),
    ...uploadedTopics.filter((t) => !DEFAULT_TOPICS.includes(t)),
    ...DEFAULT_TOPICS,
  ];

  const learnConceptPresetTopics = [
    ...uploadedTopics.filter((t) => !DEFAULT_TOPICS.includes(t)),
    ...DEFAULT_TOPICS,
  ];

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  useEffect(() => {
    setErrorMsg(null);
  }, [activity]);

  const sendTurn = async (opts: {
    userMessage?: string;
    visibleUserText?: string;
    action: TutorAction;
    topicOverride?: string;
    difficultyOverride?: DifficultyLevel;
  }) => {
    if (isLoading) return;
    setErrorMsg(null);
    setIsLoading(true);

    const outgoingUserMsg: ChatMessage | null = opts.visibleUserText
      ? {
          id: `u-${Date.now()}`,
          role: 'user',
          content: opts.visibleUserText,
          createdAt: new Date().toISOString(),
          action: opts.action,
        }
      : null;

    const historyForApi = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    if (outgoingUserMsg) {
      onAppendMessages([outgoingUserMsg]);
    }

    const topicToUse =
      opts.topicOverride ??
      (activity === 'practice_questions' ? practiceProgress.currentTopic : undefined);

    const difficultyToUse = opts.difficultyOverride ?? practiceProgress.difficulty;

    if (
      opts.action === 'generate_question' ||
      opts.action === 'explain_concept' ||
      (activity === 'practice_questions' && opts.action === 'skip_explanation')
    ) {
      onInvalidateActivitySim();
    }

    try {
      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activity,
          messages: historyForApi,
          userMessage: opts.userMessage,
          action: opts.action,
          topic: topicToUse,
          presetTopics:
            activity === 'learn_concept' ? learnConceptPresetTopics : undefined,
          difficulty: difficultyToUse,
          materials: activeMaterials.map((m) => ({
            name: m.name,
            extractedText: m.extractedText,
          })),
        }),
      });

      const data = (await response.json()) as TutorResponsePayload & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Unable to reach the tutoring service.');
      }

      const tutorMsg: ChatMessage = {
        id: `t-${Date.now()}`,
        role: 'tutor',
        content: data.reply,
        createdAt: new Date().toISOString(),
        simulationSuggestion: data.simulationSuggestion,
        simulationParams: data.simulationParams,
        practiceOutcome: data.practiceOutcome,
      };

      onAppendMessages([tutorMsg]);

      if (activity === 'learn_concept' && opts.action === 'message' && data.matchedTopic) {
        const matchedPreset = learnConceptPresetTopics.find(
          (t) => t.toLowerCase() === data.matchedTopic!.toLowerCase()
        );
        if (matchedPreset) {
          onSelectConceptTopic(matchedPreset);
        } else if (data.matchedTopic === 'Custom topic') {
          onSelectConceptTopic(CUSTOM_TOPIC_VALUE);
        }
      }

      if (data.practiceOutcome === 'new_question') {
        onInvalidateActivitySim();
      } else if (
        (activity === 'homework_help' || activity === 'learn_concept') &&
        opts.action === 'message' &&
        data.simulationSuggestion &&
        data.simulationParams
      ) {
        onInvalidateActivitySim(data.simulationSuggestion, data.simulationParams);
      }

      if (activity === 'practice_questions') {
        if (data.practiceOutcome === 'correct') {
          onUpdatePracticeProgress((prev) => ({
            ...prev,
            attempted: prev.attempted + 1,
            correct: prev.correct + 1,
            streak: prev.streak + 1,
          }));
        } else if (
          data.practiceOutcome === 'incorrect' ||
          data.practiceOutcome === 'revealed'
        ) {
          onUpdatePracticeProgress((prev) => ({
            ...prev,
            attempted: prev.attempted + 1,
            streak: 0,
          }));
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Something went wrong while contacting Gemini. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isLoading) return;
    setInputText('');
    void sendTurn({
      userMessage: trimmed,
      visibleUserText: trimmed,
      action: 'message',
    });
  };

  const simLabel = (kind: SimulationKind) =>
    kind === 'inclined_plane' ? 'Show Inclined Plane Sim' : 'Show 1D Motion Sim';

  return (
    <section className="rounded-2xl bg-[#11192B] border border-slate-800/90 flex flex-col min-h-[600px] lg:h-[calc(100vh-116px)]">
      {/* Activity Header & Contextual Controls */}
      <div className="px-5 py-4 border-b border-slate-800/80 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-100">
              {activity === 'homework_help' && 'Homework Help'}
              {activity === 'practice_questions' && 'Practice Questions'}
              {activity === 'learn_concept' && 'Learn a Concept'}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {activity === 'homework_help' &&
                'Paste a mechanics problem for step-by-step guidance without spoiling the answer.'}
              {activity === 'practice_questions' &&
                'Work through one question at a time with instant feedback and mistake checks.'}
              {activity === 'learn_concept' &&
                'Describe what you are stuck on in plain language, upload notes, or optionally browse topics.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenMaterials}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0B101B] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-blue-400" />
              {activeMaterials.length > 0
                ? `${activeMaterials.length} Study File${activeMaterials.length > 1 ? 's' : ''} Active`
                : 'Attach Study Notes'}
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={onResetActivityChat}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Practice Questions Controls */}
        {activity === 'practice_questions' && (
          <div className="pt-2 border-t border-slate-800/70 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Practice topic"
                value={practiceProgress.currentTopic}
                onChange={(e) =>
                  onUpdatePracticeProgress((prev) => ({
                    ...prev,
                    currentTopic: e.target.value,
                  }))
                }
                className="flex-1 min-w-[200px] rounded-lg bg-[#0B101B] border border-slate-700/80 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              >
                {practiceTopics.map((topic) => (
                  <option key={topic} value={topic}>
                    {topic}
                  </option>
                ))}
              </select>

              <div
                className="flex items-center gap-1 p-1 rounded-lg bg-[#0B101B] border border-slate-800"
                role="group"
                aria-label="Difficulty level"
              >
                {(['easy', 'medium', 'difficult'] as DifficultyLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() =>
                      onUpdatePracticeProgress((prev) => ({ ...prev, difficulty: lvl }))
                    }
                    className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      practiceProgress.difficulty === lvl
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={isLoading}
                onClick={() =>
                  void sendTurn({
                    action: 'generate_question',
                    visibleUserText: `Generate a ${practiceProgress.difficulty} practice question on ${practiceProgress.currentTopic}.`,
                    topicOverride: practiceProgress.currentTopic,
                    difficultyOverride: practiceProgress.difficulty,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                New Question
              </button>
            </div>

            {/* Clean Unboxed Session Progress Metadata */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 font-mono tabular-nums">
              <span>Attempted: {practiceProgress.attempted}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Solved: {practiceProgress.correct}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Streak: {practiceProgress.streak}</span>
              {practiceProgress.attempted > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-blue-300">
                    Accuracy:{' '}
                    {Math.round(
                      (practiceProgress.correct / practiceProgress.attempted) * 100
                    )}
                    %
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {/* Learn a Concept Controls */}
        {activity === 'learn_concept' && (
          <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="learn-concept-topic-select"
              className="text-xs font-medium text-slate-400 whitespace-nowrap"
            >
              Browse Topics (Optional)
            </label>
            <select
              id="learn-concept-topic-select"
              aria-label="Browse Topics (Optional)"
              value={selectedConceptTopic}
              onChange={(e) => onSelectConceptTopic(e.target.value)}
              className="flex-1 min-w-[210px] rounded-lg bg-[#0B101B] border border-slate-700/80 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            >
              <option value="">Choose a topic...</option>
              {selectedConceptTopic === CUSTOM_TOPIC_VALUE && (
                <option value={CUSTOM_TOPIC_VALUE} disabled>
                  Custom topic
                </option>
              )}
              {learnConceptPresetTopics.map((topic) => (
                <option key={topic} value={topic}>
                  {topic}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={
                isLoading ||
                !selectedConceptTopic ||
                selectedConceptTopic === CUSTOM_TOPIC_VALUE
              }
              onClick={() =>
                void sendTurn({
                  action: 'explain_concept',
                  visibleUserText: `Explain ${selectedConceptTopic} with a simple example.`,
                  topicOverride: selectedConceptTopic,
                })
              }
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                selectedConceptTopic && selectedConceptTopic !== CUSTOM_TOPIC_VALUE
                  ? 'bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white'
                  : 'bg-slate-800/80 disabled:opacity-45 text-slate-300 border border-slate-700'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Explain Concept
            </button>
          </div>
        )}
      </div>

      {/* Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-center max-w-xl mx-auto py-8 space-y-5">
            <div className="space-y-2">
              <h2 className="text-base font-semibold text-slate-100">
                {activity === 'homework_help' && 'Ready to work through your homework problem'}
                {activity === 'practice_questions' &&
                  'Select a topic and difficulty above to start practicing'}
                {activity === 'learn_concept' &&
                  "Describe what you're confused about — no topic name needed"}
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                {activity === 'homework_help' &&
                  'Type or paste your assignment question below. I will walk through it one step at a time, check your reasoning, and open a live simulation when applicable.'}
                {activity === 'practice_questions' &&
                  'Click "New Question" to generate a problem tailored to your topic, difficulty, and any uploaded lecture notes.'}
                {activity === 'learn_concept' &&
                  'Use the chat box below to explain what is confusing you in everyday words, paste part of a problem, or upload lecture notes or homework. You can also browse topics above anytime.'}
              </p>
            </div>

            {activity === 'homework_help' && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-400">
                  Or start with an example problem:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SAMPLE_HOMEWORK_PROBLEMS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() =>
                        void sendTurn({
                          userMessage: sample.prompt,
                          visibleUserText: sample.prompt,
                          action: 'message',
                        })
                      }
                      className="text-left rounded-xl bg-[#0B101B] hover:bg-slate-900 border border-slate-800 hover:border-blue-500/50 p-3.5 transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-blue-300 mb-1">
                        {sample.label}
                      </div>
                      <div className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                        {sample.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activity === 'learn_concept' && (
              <div className="space-y-3">
                {activeMaterials.length > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      void sendTurn({
                        userMessage:
                          'Please look at my uploaded study material, identify the main kinematics or dynamics concepts in it, and ask which one I want to start with.',
                        visibleUserText:
                          'Identify the main kinematics and dynamics concepts in my uploaded notes.',
                        action: 'message',
                      })
                    }
                    className="w-full text-left rounded-xl bg-[#0B101B] hover:bg-slate-900 border border-blue-500/40 hover:border-blue-400 p-3.5 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-blue-300 mb-1">
                      Identify concepts from your uploaded material
                    </div>
                    <div className="text-xs text-slate-300 leading-relaxed">
                      Active files: {activeMaterials.map((m) => m.name).join(', ')}
                    </div>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenMaterials}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#0B101B] hover:bg-slate-900 text-slate-200 border border-slate-800 hover:border-blue-500/50 transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-400" />
                    Upload lecture notes or homework to find the concepts automatically
                  </button>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-400">
                    Or ask in everyday words like:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SAMPLE_CONCEPT_PROMPTS.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() =>
                          void sendTurn({
                            userMessage: sample.prompt,
                            visibleUserText: sample.prompt,
                            action: 'message',
                          })
                        }
                        className="text-left rounded-xl bg-[#0B101B] hover:bg-slate-900 border border-slate-800 hover:border-blue-500/50 p-3.5 transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-blue-300 mb-1">
                          {sample.label}
                        </div>
                        <div className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                          {sample.prompt}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 ${
                  msg.role === 'user'
                    ? 'bg-blue-600/20 border border-blue-500/30 text-slate-100'
                    : 'bg-[#0B101B] border border-slate-800 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-4 mb-1.5 text-[11px] text-slate-400">
                  <span className="font-medium text-slate-300">
                    {msg.role === 'user' ? 'You' : 'MechSim Tutor'}
                  </span>
                </div>

                {msg.role === 'user' ? (
                  <p className="text-[15px] leading-relaxed whitespace-pre-line text-slate-100">
                    {msg.content}
                  </p>
                ) : (
                  <MathText text={msg.content} />
                )}

                {/* Contextual "Show Simulation" button ONLY for implemented simulations */}
                {msg.role === 'tutor' &&
                  (msg.simulationSuggestion === 'inclined_plane' ||
                    msg.simulationSuggestion === 'kinematics_1d') && (
                    <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSimulation(
                            msg.simulationSuggestion!,
                            msg.id,
                            msg.simulationParams
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <PlayCircle className="w-4 h-4" />
                        Show Simulation
                      </button>
                      <span className="text-[11px] text-slate-400">
                        {simLabel(msg.simulationSuggestion).replace('Show ', '')}
                      </span>
                    </div>
                  )}
              </div>
            </div>
          ))
        )}

        {isLoading && (
          <div className="flex items-center gap-2.5 text-xs text-slate-400 px-2">
            <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
            <span>Thinking through the mechanics step...</span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl bg-red-950/40 border border-red-800/60 px-4 py-3 text-sm text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div ref={threadEndRef} />
      </div>

      {/* Quick Tutoring Action Bar + Message Composer */}
      <div className="p-4 border-t border-slate-800/80 bg-[#0D1424] rounded-b-2xl space-y-3 shrink-0">
        {messages.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activity === 'homework_help' && (
              <>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    void sendTurn({
                      action: 'hint',
                      visibleUserText: 'Can I get a hint for this step?',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                  Request Hint
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    void sendTurn({
                      action: 'skip_explanation',
                      visibleUserText: 'Skip the explanation and go to the next step.',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5 text-blue-400" />
                  Skip Explanation
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    void sendTurn({
                      action: 'full_solution',
                      visibleUserText: 'Please show the complete worked solution.',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-purple-400" />
                  Full Solution
                </button>
              </>
            )}

            {activity === 'practice_questions' && (
              <>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    void sendTurn({
                      action: 'hint',
                      visibleUserText: 'Can I get a hint for this question?',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                  Hint
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    void sendTurn({
                      action: 'full_solution',
                      visibleUserText: 'Reveal the worked answer.',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-purple-400" />
                  Reveal Answer
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    void sendTurn({
                      action: 'skip_explanation',
                      visibleUserText: 'Skip to the next question.',
                      topicOverride: practiceProgress.currentTopic,
                      difficultyOverride: practiceProgress.difficulty,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5 text-blue-400" />
                  Next Question
                </button>
              </>
            )}

            {activity === 'learn_concept' && (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  const hasPreset =
                    Boolean(selectedConceptTopic) &&
                    selectedConceptTopic !== CUSTOM_TOPIC_VALUE;
                  void sendTurn({
                    action: 'try_practice_from_concept',
                    visibleUserText: `Let me try a practice question on ${
                      hasPreset ? selectedConceptTopic : 'what we just discussed'
                    }.`,
                    topicOverride: hasPreset ? selectedConceptTopic : undefined,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                Try a Practice Question
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-end gap-2.5">
          <textarea
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder={
              activity === 'homework_help'
                ? 'Type your homework problem or reply to the current step...'
                : activity === 'practice_questions'
                  ? 'Type your answer or show your work...'
                  : "Describe what you're confused about in everyday language (no topic name needed)..."
            }
            className="flex-1 resize-none rounded-xl bg-[#0B101B] border border-slate-700/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={isLoading || inputText.trim().length === 0}
            aria-label="Send message"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
