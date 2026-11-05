import { describe, expect, it } from 'vitest';
import type {
  PronunciationAssessment,
  WordConfidence,
} from '../types';
import {
  categoryLabel,
  countWords,
  isAssessedWord,
  issueForWord,
  mapWhisperWords,
  pronunciationReasonMessage,
  scoreTone,
  selectPronunciationHints,
  tokenizeDisplay,
} from './pronunciation';

function confidence(word: string, probability: number): WordConfidence {
  return { word, start: 0, end: 0, probability };
}

describe('pronunciation display utils', () => {
  it('tokenizes words and keeps punctuation for rendering', () => {
    const tokens = tokenizeDisplay("I think, don't stop!");
    expect(tokens.map((token) => token.text)).toEqual([
      'I',
      ' ',
      'think',
      ', ',
      "don't",
      ' ',
      'stop',
      '!',
    ]);
    expect(tokens.map((token) => token.wordIndex)).toEqual([
      0,
      null,
      1,
      null,
      2,
      null,
      3,
      null,
    ]);
  });

  it('selects only low-confidence content words and limits hints', () => {
    const words = [
      confidence('I', 0.1),
      confidence('the', 0.2),
      confidence('think', 0.45),
      confidence('car', 0.55),
      confidence('house', 0.95),
    ];
    expect(selectPronunciationHints(words).map((hint) => hint.word)).toEqual([
      'think',
      'car',
    ]);
  });

  it('maps whisper words to display indexes even with punctuation tokens', () => {
    const text = 'I think, this is good.';
    const words = [
      confidence(' I', 0.9),
      confidence(' think', 0.4),
      confidence(',', 0.9),
      confidence(' this', 0.8),
      confidence(' is', 0.9),
      confidence(' good', 0.5),
    ];
    const mapped = mapWhisperWords(text, words);
    expect(mapped.get(0)?.confidence.word).toBe(' I');
    expect(mapped.get(1)?.sourceIndex).toBe(1);
    expect(mapped.get(2)?.sourceIndex).toBe(3);
    expect(mapped.get(4)?.confidence.probability).toBe(0.5);
  });

  it('reads assessment issues by backend word index', () => {
    const assessment: PronunciationAssessment = {
      layer: 2,
      reliable: true,
      reason: null,
      overallScore: 75,
      words: [
        {
          index: 1,
          word: 'think',
          score: 75,
          expectedIpa: 'θ ɪ ŋ k',
          heardIpa: 't ɪ ŋ k',
        },
      ],
      issues: [
        {
          category: 'th_voiceless',
          wordIndex: 1,
          word: 'think',
          expectedIpa: 'θ ɪ ŋ k',
          heardIpa: 't ɪ ŋ k',
          tip: 'Língua entre os dentes.',
          severity: 'high',
          score: 75,
        },
      ],
      heardIpa: 'a ɪ t ɪ ŋ k',
      confidence: 0.9,
    };

    expect(isAssessedWord(assessment, 1)).toBe(true);
    expect(isAssessedWord(assessment, 0)).toBe(false);
    expect(issueForWord(assessment, 1)?.category).toBe('th_voiceless');
    expect(issueForWord(assessment, 0)).toBeUndefined();
  });

  it('exposes labels and friendly reasons', () => {
    expect(categoryLabel('ed_ending')).toBe('Final -ed');
    expect(categoryLabel('unknown')).toBe('Pronúncia');
    expect(pronunciationReasonMessage('silent_audio')).toContain('Não ouvi');
    expect(scoreTone(90)).toBe('good');
    expect(scoreTone(75)).toBe('ok');
    expect(scoreTone(50)).toBe('low');
    expect(countWords("I think, don't stop!")).toBe(4);
  });
});
