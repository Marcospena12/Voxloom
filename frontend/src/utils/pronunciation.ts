import type {
  PronunciationAssessment,
  PronunciationIssue,
  WordConfidence,
} from '../types';

const WORD_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
const DISPLAY_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?|[^A-Za-z]+/g;

export const PRONUNCIATION_CATEGORY_LABELS: Record<string, string> = {
  th_voiceless: 'TH sem voz',
  th_voiced: 'TH com voz',
  epenthetic_vowel: 'Vogal extra',
  ed_ending: 'Final -ed',
  ship_sheep: 'ship x sheep',
  h_initial: 'H inicial',
  final_r: 'R final',
};

export function categoryLabel(category: string): string {
  return PRONUNCIATION_CATEGORY_LABELS[category] || 'Pronúncia';
}

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'but',
  'so',
  'to',
  'of',
  'in',
  'on',
  'at',
  'is',
  'are',
  'was',
  'were',
  'am',
  'be',
  'been',
  'it',
  'this',
  'that',
  'these',
  'those',
  'i',
  'you',
  'he',
  'she',
  'we',
  'they',
  'my',
  'your',
  'his',
  'her',
  'our',
  'their',
  'me',
  'him',
  'us',
  'them',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'will',
  'would',
  'can',
  'could',
  'should',
  'not',
  'no',
  'yes',
  'oh',
  'um',
  'uh',
]);

export interface DisplayToken {
  text: string;
  wordIndex: number | null;
}

export interface PronunciationHint {
  wordIndex: number;
  word: string;
  probability: number;
}

export interface MatchedConfidence {
  confidence: WordConfidence;
  sourceIndex: number;
}

export function normalizeWord(value: string): string {
  return value
    .toLowerCase()
    .replace(/^[^a-z']+/, '')
    .replace(/[^a-z']+$/, '');
}

export function tokenizeDisplay(text: string): DisplayToken[] {
  const tokens: DisplayToken[] = [];
  let wordIndex = 0;
  for (const match of text.matchAll(DISPLAY_RE)) {
    const value = match[0];
    const isWord = /^[A-Za-z]/.test(value);
    tokens.push({ text: value, wordIndex: isWord ? wordIndex++ : null });
  }
  return tokens;
}

export function isContentWord(word: string): boolean {
  const normalized = normalizeWord(word);
  return (
    normalized.length >= 3 &&
    !STOPWORDS.has(normalized) &&
    !/^\d+$/.test(normalized)
  );
}

export function selectPronunciationHints(
  words: WordConfidence[],
  maxHints = 2
): PronunciationHint[] {
  return words
    .map((word, wordIndex) => ({
      wordIndex,
      word: normalizeWord(word.word),
      probability: Number(word.probability),
    }))
    .filter(
      (hint) =>
        Number.isFinite(hint.probability) &&
        hint.probability < 0.6 &&
        isContentWord(hint.word)
    )
    .sort((a, b) => a.probability - b.probability)
    .slice(0, maxHints);
}

export function mapWhisperWords(
  text: string,
  words: WordConfidence[]
): Map<number, MatchedConfidence> {
  const displayWords = tokenizeDisplay(text).filter(
    (token) => token.wordIndex !== null
  );
  const result = new Map<number, MatchedConfidence>();
  let cursor = 0;

  for (const token of displayWords) {
    const target = normalizeWord(token.text);
    if (!target) continue;

    let found = -1;
    const limit = Math.min(words.length, cursor + 3);
    for (let index = cursor; index < limit; index++) {
      if (normalizeWord(words[index].word) === target) {
        found = index;
        break;
      }
    }

    if (found >= 0) {
      result.set(token.wordIndex as number, {
        confidence: words[found],
        sourceIndex: found,
      });
      cursor = found + 1;
    }
  }

  return result;
}

export function issueForWord(
  assessment: PronunciationAssessment | undefined,
  wordIndex: number
): PronunciationIssue | undefined {
  return assessment?.issues.find((issue) => issue.wordIndex === wordIndex);
}

export function isAssessedWord(
  assessment: PronunciationAssessment | undefined,
  wordIndex: number
): boolean {
  return Boolean(
    assessment?.words.some((word) => word.index === wordIndex)
  );
}

export function countWords(text: string): number {
  return (text.match(WORD_RE) || []).length;
}

export function scoreTone(score: number): 'good' | 'ok' | 'low' {
  if (score >= 85) return 'good';
  if (score >= 70) return 'ok';
  return 'low';
}

export function pronunciationReasonMessage(reason: string | null): string {
  const messages: Record<string, string> = {
    empty_audio: 'O áudio chegou vazio. Tente gravar novamente.',
    silent_audio: 'Não ouvi sua voz. Fale um pouco mais alto.',
    too_short: 'A gravação foi muito curta. Repita a frase inteira.',
    empty_target: 'Não há uma frase para avaliar.',
    phonemize_failed: 'Não consegui preparar os fonemas dessa frase.',
    no_phonemes: 'Não consegui identificar os sons da fala.',
    low_confidence: 'A gravação ficou incerta. Tente em um lugar mais silencioso.',
    model_error: 'O modelo de pronúncia não está disponível agora.',
  };
  return messages[reason || ''] || 'Não consegui avaliar esta gravação.';
}
