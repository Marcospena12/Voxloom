import type { ChatMessage } from '../types';

/**
 * Truncates an assistant message to reflect only the sentences that were actually spoken
 * out loud before the student interrupted (barge-in).
 */
export function truncateInterruptedMessage(
  spokenSentences: string[],
  fixText?: string
): { sayText: string; fixText?: string } {
  if (spokenSentences.length === 0) {
    return {
      sayText: '… [interrupted]',
      fixText: undefined,
    };
  }

  const combined = spokenSentences.join(' ').trim();
  return {
    sayText: `${combined} … [interrupted]`,
    fixText,
  };
}

/**
 * Helper to update message history when barge-in occurs.
 */
export function applyBargeInToHistory(
  messages: ChatMessage[],
  assistantMsgId: string,
  spokenSentences: string[],
  fixText?: string
): ChatMessage[] {
  const truncated = truncateInterruptedMessage(spokenSentences, fixText);
  return messages.map((m) => {
    if (m.id === assistantMsgId) {
      return {
        ...m,
        sayText: truncated.sayText,
        fixText: truncated.fixText,
        rawText: `<say>${truncated.sayText}</say>${truncated.fixText ? `<fix>${truncated.fixText}</fix>` : ''}`,
        interrupted: true,
      };
    }
    return m;
  });
}
