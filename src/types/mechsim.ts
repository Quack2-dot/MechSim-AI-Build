export type StudyActivity = 'homework_help' | 'practice_questions' | 'learn_concept';

export type DifficultyLevel = 'easy' | 'medium' | 'difficult';

export type SimulationKind = 'inclined_plane' | 'kinematics_1d';

export type TutorAction =
  | 'message'
  | 'hint'
  | 'skip_explanation'
  | 'full_solution'
  | 'generate_question'
  | 'explain_concept'
  | 'try_practice_from_concept';

export type PracticeOutcome =
  | 'none'
  | 'new_question'
  | 'correct'
  | 'incorrect'
  | 'revealed';

export interface SimulationParams {
  massKg?: number;
  angleDeg?: number;
  muK?: number;
  muS?: number;
  x0?: number;
  v0?: number;
  accel?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'tutor';
  content: string;
  createdAt: string;
  action?: TutorAction;
  simulationSuggestion?: SimulationKind | null;
  simulationParams?: SimulationParams | null;
  practiceOutcome?: PracticeOutcome;
}

export interface StudyMaterial {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  extractedText: string;
  topics: string[];
  active: boolean;
  uploadedAt: string;
}

export interface PracticeProgress {
  attempted: number;
  correct: number;
  streak: number;
  currentTopic: string;
  difficulty: DifficultyLevel;
}

export interface TutorRequestPayload {
  activity: StudyActivity;
  messages: Array<{ role: 'user' | 'tutor'; content: string }>;
  userMessage?: string;
  action?: TutorAction;
  topic?: string;
  presetTopics?: string[];
  difficulty?: DifficultyLevel;
  materials?: Array<{ name: string; extractedText: string }>;
}

export interface TutorResponsePayload {
  reply: string;
  simulationSuggestion: SimulationKind | null;
  simulationParams: SimulationParams | null;
  practiceOutcome: PracticeOutcome;
  matchedTopic?: string | null;
}

export interface LoadedSimulationContext {
  sourceKey: string;
  activity: StudyActivity;
  simKind: SimulationKind;
  questionParams: SimulationParams | null;
}

export interface InclinedPlaneSliderState {
  massKg: number;
  angleDeg: number;
  muK: number;
  linkStaticToKinetic: boolean;
  customMuS: number;
  initialVelocity: number;
}

export interface Kinematics1DSliderState {
  x0: number;
  v0: number;
  accel: number;
}
