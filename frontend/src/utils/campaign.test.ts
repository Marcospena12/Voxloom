import { describe, expect, it } from 'vitest';
import type {
  CampaignErrorEntry,
  CampaignPhase,
  CampaignProgress,
  CampaignQuestion,
} from '../types';
import {
  buildJudgePrompt,
  evaluateAttempt,
  isTaskUnlocked,
  mergeTaskResult,
  parseJudgeResponse,
  starsForFirstTry,
} from './campaign';

const question: CampaignQuestion = {
  id: 'q-1',
  prompt: 'What do you do in the morning?',
  target: 'Present simple',
  model_answer: 'I wake up early.',
  hint_pt: 'Use o presente simples.',
};

function phase(id: string, taskIds: string[]): CampaignPhase {
  return {
    id,
    title: id,
    grammar: 'grammar',
    intro_pt: 'intro',
    tasks: taskIds.map((taskId) => ({
      id: taskId,
      title: taskId,
      grammar: 'grammar',
      intro_pt: 'intro',
      questions: [],
    })),
  };
}

function progress(
  tasks: CampaignProgress['tasks'] = {},
  reviewQueue: string[] = []
): CampaignProgress {
  return { version: 1, tasks, reviewQueue };
}

describe('parseJudgeResponse', () => {
  it('accepts a valid JSON object', () => {
    expect(
      parseJudgeResponse(
        '{"correct": false, "on_topic": true, "corrected": "I wake up early.", "error_pt": "Use o presente."}'
      )
    ).toEqual({
      correct: false,
      on_topic: true,
      corrected: 'I wake up early.',
      error_pt: 'Use o presente.',
    });
  });

  it('extracts JSON from markdown fences and surrounding text', () => {
    const raw =
      'Sure, here it is:\n```json\n{"correct": true, "on_topic": true, "corrected": "I am tired.", "error_pt": ""}\n```';
    expect(parseJudgeResponse(raw)?.correct).toBe(true);
  });

  it('returns null for invalid JSON', () => {
    expect(parseJudgeResponse('not json')).toBeNull();
    expect(parseJudgeResponse('{"correct": true')).toBeNull();
  });

  it('returns null when required booleans are missing or wrong typed', () => {
    expect(parseJudgeResponse('{"correct": "true", "on_topic": true}')).toBeNull();
    expect(parseJudgeResponse('{"correct": true}')).toBeNull();
    expect(parseJudgeResponse('[]')).toBeNull();
  });

  it('defaults optional strings to empty', () => {
    expect(parseJudgeResponse('{"correct": true, "on_topic": true}')).toEqual({
      correct: true,
      on_topic: true,
      corrected: '',
      error_pt: '',
    });
  });
});

describe('evaluateAttempt', () => {
  const correct = { correct: true, on_topic: true, corrected: '', error_pt: '' };
  const wrong = {
    correct: false,
    on_topic: true,
    corrected: 'I wake up early.',
    error_pt: 'Use o presente.',
  };
  const offTopic = {
    correct: false,
    on_topic: false,
    corrected: '',
    error_pt: '',
  };

  it('asks to repeat without counting when the judge JSON is invalid', () => {
    expect(evaluateAttempt(1, null)).toEqual({
      action: 'ask-repeat',
      attempts: 1,
      showAnswer: false,
    });
  });

  it('repeats off-topic answers without counting an attempt', () => {
    expect(evaluateAttempt(1, offTopic)).toEqual({
      action: 'repeat',
      attempts: 1,
      showAnswer: false,
    });
  });

  it('accepts correct answers', () => {
    expect(evaluateAttempt(0, correct)).toMatchObject({
      action: 'accept',
      showAnswer: false,
    });
  });

  it('retries wrong answers and reveals on the third attempt', () => {
    expect(evaluateAttempt(0, wrong)).toEqual({
      action: 'retry',
      attempts: 1,
      showAnswer: true,
    });
    expect(evaluateAttempt(1, wrong)).toEqual({
      action: 'retry',
      attempts: 2,
      showAnswer: true,
    });
    expect(evaluateAttempt(2, wrong)).toEqual({
      action: 'reveal',
      attempts: 3,
      showAnswer: true,
    });
  });

  it('in gentle mode shows only a hint on the first wrong attempt', () => {
    expect(evaluateAttempt(0, wrong, true)).toEqual({
      action: 'hint',
      attempts: 1,
      showAnswer: false,
    });
    expect(evaluateAttempt(1, wrong, true)).toEqual({
      action: 'retry',
      attempts: 2,
      showAnswer: true,
    });
    expect(evaluateAttempt(2, wrong, true)).toMatchObject({
      action: 'reveal',
      attempts: 3,
    });
  });

  it('clamps attempts to the maximum', () => {
    expect(evaluateAttempt(9, wrong).attempts).toBe(3);
  });
});

describe('starsForFirstTry', () => {
  it('gives 3 stars from 7 correct first tries', () => {
    expect(starsForFirstTry(8)).toBe(3);
    expect(starsForFirstTry(7)).toBe(3);
  });

  it('gives 2 stars from 5 or 6 correct first tries', () => {
    expect(starsForFirstTry(6)).toBe(2);
    expect(starsForFirstTry(5)).toBe(2);
  });

  it('gives 1 star just for completing', () => {
    expect(starsForFirstTry(4)).toBe(1);
    expect(starsForFirstTry(0)).toBe(1);
  });
});

describe('isTaskUnlocked', () => {
  const phases = [
    phase('phase-01', ['task-01', 'task-02', 'task-03']),
    phase('phase-02', ['task-04']),
  ];

  it('always unlocks the first task', () => {
    expect(isTaskUnlocked(phases, progress(), 'task-01')).toBe(true);
  });

  it('locks the next task until the previous one is completed', () => {
    expect(isTaskUnlocked(phases, progress(), 'task-02')).toBe(false);
    const withFirstDone = progress({
      'task-01': { stars: 1, bestFirstTry: 4, completedAt: 1 },
    });
    expect(isTaskUnlocked(phases, withFirstDone, 'task-02')).toBe(true);
    expect(isTaskUnlocked(phases, withFirstDone, 'task-03')).toBe(false);
  });

  it('keeps phases sequential', () => {
    const partial = progress({
      'task-01': { stars: 2, bestFirstTry: 5, completedAt: 1 },
      'task-02': { stars: 2, bestFirstTry: 5, completedAt: 2 },
      'task-03': { stars: 2, bestFirstTry: 5, completedAt: 3 },
    });
    expect(isTaskUnlocked(phases, partial, 'task-04')).toBe(true);
  });

  it('returns false for unknown tasks', () => {
    expect(isTaskUnlocked(phases, progress(), 'missing')).toBe(false);
  });
});

describe('mergeTaskResult', () => {
  const error: CampaignErrorEntry = {
    questionId: 'q-1',
    prompt: 'prompt',
    studentAnswer: 'I goed',
    corrected: 'I went',
    errorPt: 'Passado de go é went.',
  };

  it('stores stars, best first try and completion time', () => {
    const next = mergeTaskResult(progress(), 'task-01', {
      firstTryHits: 6,
      stars: 2,
      errors: [error],
      completedAt: 123,
    });
    expect(next.tasks['task-01']).toEqual({
      stars: 2,
      bestFirstTry: 6,
      completedAt: 123,
    });
    expect(next.reviewQueue).toEqual(['q-1']);
  });

  it('keeps the best result when replaying a task', () => {
    const first = mergeTaskResult(progress(), 'task-01', {
      firstTryHits: 7,
      stars: 3,
      errors: [],
      completedAt: 100,
    });
    const second = mergeTaskResult(first, 'task-01', {
      firstTryHits: 4,
      stars: 1,
      errors: [],
      completedAt: 200,
    });
    expect(second.tasks['task-01'].stars).toBe(3);
    expect(second.tasks['task-01'].bestFirstTry).toBe(7);
  });

  it('does not duplicate review queue entries', () => {
    const first = mergeTaskResult(progress(), 'task-01', {
      firstTryHits: 4,
      stars: 1,
      errors: [error],
      completedAt: 100,
    });
    const second = mergeTaskResult(first, 'task-02', {
      firstTryHits: 4,
      stars: 1,
      errors: [error],
      completedAt: 200,
    });
    expect(second.reviewQueue).toEqual(['q-1']);
  });
});

describe('buildJudgePrompt', () => {
  it('includes the question, example answer and JSON rules', () => {
    const prompt = buildJudgePrompt(question, 'I wake up early.');
    expect(prompt).toContain(question.prompt);
    expect(prompt).toContain(question.model_answer);
    expect(prompt).toContain(question.target);
    expect(prompt).toContain('I wake up early.');
    expect(prompt).toContain('"correct"');
    expect(prompt).toContain('on_topic');
    expect(prompt).not.toContain('/no_think');
  });

  it('appends /no_think when requested', () => {
    expect(buildJudgePrompt(question, 'answer', { noThink: true })).toContain(
      '/no_think'
    );
  });
});
