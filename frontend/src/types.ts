export type TabType =
  | 'practice'
  | 'campaign'
  | 'pronunciation'
  | 'material'
  | 'settings';

export type ProviderType = 'ollama' | 'lmstudio' | 'openai' | 'custom';

export type TtsEngine = 'kokoro' | 'browser' | 'api';

export type SttEngine = 'local' | 'browser';

export type PronunciationMode = 'whisper' | 'phoneme';

export type PronunciationSource = 'conversation' | 'practice';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted';

export interface LatencyBreakdown {
  vadEndToSttEndMs: number;
  sttEndToFirstTokenMs: number;
  firstTokenToFirstSentenceMs: number;
  firstSentenceToFirstAudioMs: number;
  totalLatencyMs: number;
  timestamp: number;
}

export interface WordConfidence {
  word: string;
  start: number;
  end: number;
  probability: number;
}

export interface PronunciationWordScore {
  index: number;
  word: string;
  score: number;
  expectedIpa: string;
  heardIpa: string;
}

export interface PronunciationIssue {
  category: string;
  wordIndex: number;
  word: string;
  expectedIpa: string;
  heardIpa: string;
  tip: string;
  severity: 'high' | 'medium' | 'low' | string;
  score: number;
}

export interface PronunciationAssessment {
  layer: 2;
  reliable: boolean;
  reason: string | null;
  overallScore: number;
  words: PronunciationWordScore[];
  issues: PronunciationIssue[];
  heardIpa: string;
  confidence: number;
  model?: string;
  duration?: number;
  source?: PronunciationSource;
}

export interface Settings {
  provider: ProviderType;
  url: string;
  model: string;
  nothink: string;
  key: string;
  tts: TtsEngine;
  ttsUrl: string;
  ttsKey: string;
  ttsModel: string;
  ttsVoice: string;
  voice: string;
  name: string;
  lang: string;
  level: string;
  topic: string;
  style: string;
  // TTS Marco 3
  kokoroVoice: string;
  kokoroSpeed: number;
  // STT Marco 2
  stt: SttEngine;
  sttModel: string;
  sttAutoDetect: boolean;
  vadBaseSilenceMs: number;
  vadExtendedSilenceMs: number;
  vadPositiveThreshold: number;
  // Pronúncia Marco 5
  pronunciation: boolean;
  pronunciationMode: PronunciationMode;
  // Campanha
  campaignHintFirst: boolean;
  // Debug / Latency Marco 4
  debugLatency: boolean;
}

export interface Profile {
  name: string;
  provider: ProviderType;
  url: string;
  model: string;
  key: string;
}

export interface Note {
  name: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'error';
  sayText: string;
  fixText?: string;
  rawText?: string;
  meta?: string;
  words?: WordConfidence[];
  pronunciation?: PronunciationAssessment;
  pronunciationPending?: boolean;
  sttConfidence?: number;
  createdAt?: number;
  latency?: LatencyBreakdown;
  interrupted?: boolean;
}

export interface CampaignQuestion {
  id: string;
  prompt: string;
  target: string;
  model_answer: string;
  hint_pt: string;
}

export interface CampaignTask {
  id: string;
  title: string;
  grammar: string;
  intro_pt: string;
  questions: CampaignQuestion[];
}

export interface CampaignPhase {
  id: string;
  title: string;
  grammar: string;
  intro_pt: string;
  is_test?: boolean;
  tasks: CampaignTask[];
}

export interface JudgeResult {
  correct: boolean;
  on_topic: boolean;
  corrected: string;
  error_pt: string;
}

export interface CampaignTaskProgress {
  stars: number;
  bestFirstTry: number;
  completedAt?: number;
}

export interface CampaignProgress {
  version: 1;
  tasks: Record<string, CampaignTaskProgress>;
  reviewQueue: string[];
}

export type CampaignAttemptAction =
  | 'accept'
  | 'retry'
  | 'hint'
  | 'reveal'
  | 'repeat'
  | 'ask-repeat';

export interface CampaignAttemptDecision {
  action: CampaignAttemptAction;
  attempts: number;
  showAnswer: boolean;
}

export interface CampaignErrorEntry {
  questionId: string;
  prompt: string;
  studentAnswer: string;
  corrected: string;
  errorPt: string;
}
