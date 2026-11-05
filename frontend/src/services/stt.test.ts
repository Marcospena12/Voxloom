import { describe, expect, it } from 'vitest';
import { isIncompletePhrase } from './stt';

describe('isIncompletePhrase heuristic', () => {
  it('returns true when phrase ends in a connector/conjunction', () => {
    expect(isIncompletePhrase('I wanted to go, but')).toBe(true);
    expect(isIncompletePhrase('Because')).toBe(true);
    expect(isIncompletePhrase('She said that')).toBe(true);
    expect(isIncompletePhrase('I am thinking about')).toBe(true);
    expect(isIncompletePhrase('We will travel to')).toBe(true);
  });

  it('returns true when phrase ends with trailing comma or ellipsis', () => {
    expect(isIncompletePhrase('Well,')).toBe(true);
    expect(isIncompletePhrase('I think…')).toBe(true);
    expect(isIncompletePhrase('Maybe -')).toBe(true);
  });

  it('returns false for complete sentences with terminal punctuation', () => {
    expect(isIncompletePhrase('I am fine.')).toBe(false);
    expect(isIncompletePhrase('What time is it?')).toBe(false);
    expect(isIncompletePhrase('Nice to meet you!')).toBe(false);
  });

  it('returns false for complete multi-word statements', () => {
    expect(isIncompletePhrase('I like to play guitar in my free time')).toBe(false);
  });
});
