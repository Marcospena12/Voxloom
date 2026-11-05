import { describe, expect, it } from 'vitest';
import { truncateInterruptedMessage, applyBargeInToHistory } from './history';
import type { ChatMessage } from '../types';

describe('Barge-in History Truncation', () => {
  it('truncates message to spoken sentences and appends [interrupted]', () => {
    const spoken = ['Hello there!', 'Welcome back to our class.'];
    const result = truncateInterruptedMessage(spoken, 'Dica: use have para posse');

    expect(result.sayText).toBe('Hello there! Welcome back to our class. … [interrupted]');
    expect(result.fixText).toBe('Dica: use have para posse');
  });

  it('handles barge-in before any sentence finished playing', () => {
    const result = truncateInterruptedMessage([]);
    expect(result.sayText).toBe('… [interrupted]');
    expect(result.fixText).toBeUndefined();
  });

  it('applies barge-in cleanly to chat history array', () => {
    const history: ChatMessage[] = [
      { id: '1', role: 'user', sayText: 'Hi' },
      { id: '2', role: 'assistant', sayText: 'Long response that had three whole sentences.' },
    ];

    const updated = applyBargeInToHistory(history, '2', ['First sentence spoken.']);
    expect(updated[1].sayText).toBe('First sentence spoken. … [interrupted]');
    expect(updated[1].rawText).toContain('<say>First sentence spoken. … [interrupted]</say>');
  });
});
