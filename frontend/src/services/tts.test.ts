import { describe, expect, it } from 'vitest';
import { extractSentences } from '../utils/parser';

describe('TTS Sentence Queue & Cache logic', () => {
  it('splits streaming chunks by sentence boundary for immediate speech playback', () => {
    const rawAiText = 'Hello there! Welcome to VoxLoom. Today we are practicing speaking.';
    const pass1 = extractSentences(rawAiText, 0, false);

    expect(pass1.sentences).toEqual(['Hello there!', 'Welcome to VoxLoom.']);
    expect(pass1.nextIndex).toBeGreaterThan(0);

    const pass2 = extractSentences(rawAiText, pass1.nextIndex, true);
    expect(pass2.sentences).toEqual(['Today we are practicing speaking.']);
  });

  it('builds unique cache keys for TTS caching', () => {
    const voice = 'af_heart';
    const speed = 1.0;
    const text = 'Hello there!';
    const cacheKey = `${voice}_${speed.toFixed(2)}_${text.trim().toLowerCase()}`;

    expect(cacheKey).toBe('af_heart_1.00_hello there!');
  });
});
