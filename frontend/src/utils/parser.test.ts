import { describe, expect, it } from 'vitest';
import {
  buildSttMetadata,
  buildSystemPrompt,
  extractFix,
  extractSentences,
  sayOf,
} from './parser';
import { DEFAULT_SETTINGS } from './storage';

describe('parser utils', () => {
  it('sayOf handles full <say> tag and strips thinking', () => {
    const raw = '<think>I should greet the student.</think><say>Hello there! How are you?</say><fix></fix>';
    const { s } = sayOf(raw);
    expect(s).toBe('Hello there! How are you?');
  });

  it('sayOf handles incomplete streaming <say> tag', () => {
    const raw = '<think>thinking...</think><say>Hello, welcome back!';
    const { s } = sayOf(raw);
    expect(s).toBe('Hello, welcome back!');
  });

  it('extractFix captures correction correctly', () => {
    const raw = '<say>Nice to meet you.</say><fix>"I have 20 years" -> "I am 20 years old", use "to be" for age.</fix>';
    expect(extractFix(raw)).toBe('"I have 20 years" -> "I am 20 years old", use "to be" for age.');
  });

  it('extractSentences splits on sentence boundaries and preserves trailing buffer', () => {
    const text = 'Hello there! How are you doing today? I am fine';
    const firstPass = extractSentences(text, 0, false);
    expect(firstPass.sentences).toEqual(['Hello there!', 'How are you doing today?']);
    expect(firstPass.nextIndex).toBeGreaterThan(0);

    const secondPass = extractSentences(text, firstPass.nextIndex, true);
    expect(secondPass.sentences).toEqual(['I am fine']);
  });

  it('buildSystemPrompt generates system instructions with formatting rules', () => {
    const prompt = buildSystemPrompt(
      { ...DEFAULT_SETTINGS, name: 'Emma', level: 'B2', nothink: '1' },
      [{ name: 'Phrasal Verbs', text: 'give up: desistir' }]
    );
    expect(prompt).toContain('You are Emma');
    expect(prompt).toContain('level B2');
    expect(prompt).toContain('Topic: free conversation');
    expect(prompt).toContain('TEACHING PRINCIPLES');
    expect(prompt).toContain('Adjust level');
    expect(prompt).toContain('<say>');
    expect(prompt).toContain('<fix>');
    expect(prompt).toContain('give up: desistir');
    expect(prompt).toContain('/no_think');
    expect(prompt).toContain('Meaning first');
    expect(prompt).toContain('Speech recognition errors');
    expect(prompt).toContain('Feedback policy');
    expect(prompt).toContain('Pronunciation');
    expect(prompt).toContain('Fluency');
  });

  it('buildSttMetadata marks low confidence and keeps it separate from speech', () => {
    const metadata = buildSttMetadata(0.42);
    expect(metadata).toContain('confidence=0.42');
    expect(metadata).toContain('level=low');
    expect(metadata).toContain("separate from the student's speech");
    expect(buildSttMetadata(undefined)).toContain('confidence=unknown');
  });
});
