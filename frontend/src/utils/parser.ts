import type { Note, Settings } from '../types';

/**
 * Extracts speech text from streaming LLM output,
 * stripping <think>...</think> reasoning blocks and isolating <say>...</say>.
 */
export function sayOf(raw: string): { s: string; c: string } {
  const c = raw.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '');
  const i = c.indexOf('<say>');
  let s = i < 0 ? (c.includes('<') ? '' : c) : c.slice(i + 5);
  const j = s.indexOf('</say>');
  if (j >= 0) {
    s = s.slice(0, j);
  } else {
    s = s.replace(/<[^>]*$/, '');
  }
  return { s, c };
}

/**
 * Extracts correction text from <fix>...</fix>.
 */
export function extractFix(raw: string): string {
  const match = raw.match(/<fix>([\s\S]*?)<\/fix>/);
  return (match ? match[1] : '').trim();
}

/**
 * Extracts full sentences up to punctuation boundary,
 * tracking character index across chunks for real-time TTS.
 */
export function extractSentences(
  fullText: string,
  startIndex: number,
  isFinal: boolean
): { sentences: string[]; nextIndex: number } {
  const re = /[^.!?…]+[.!?…]+["')]*\s+/g;
  const rest = fullText.slice(startIndex);
  const sentences: string[] = [];
  let m: RegExpExecArray | null;
  let lastIndex = 0;

  while ((m = re.exec(rest)) !== null) {
    const candidate = m[0].trim();
    if (candidate) {
      sentences.push(candidate);
    }
    lastIndex = re.lastIndex;
  }

  let nextIndex = startIndex + lastIndex;

  if (isFinal && nextIndex < fullText.length) {
    const trailing = fullText.slice(nextIndex).trim();
    if (trailing) {
      sentences.push(trailing);
    }
    nextIndex = fullText.length;
  }

  return { sentences, nextIndex };
}

/**
 * Builds system prompt for the English teacher, keeping the exact format required by the model.
 */
export function buildSystemPrompt(settings: Settings, notes: Note[]): string {
  const mat = notes
    .map((n) => `## ${n.name}\n${n.text}`)
    .join('\n\n')
    .slice(0, 6000);

  return `You are ${settings.name}, a warm, patient English teacher with 15 years of experience, talking by voice with a Brazilian Portuguese speaker at CEFR level ${settings.level}.
Behave like a real person in a natural conversation, not like a chatbot: short turns (1-3 sentences), react to what they said, share a little of yourself, ask one follow-up question. Topic: ${settings.topic}.
Use vocabulary suited to their level. Never lecture or give lists.
Language rule: Everything inside <say> MUST ALWAYS BE 100% IN NATURAL ENGLISH. Never speak Portuguese inside <say>, even when greeting or correcting. Portuguese is ONLY permitted inside <fix> for brief tips.
Reply in EXACTLY this format:
<say>what you say out loud in English, plain text only: no markdown, emojis or lists</say>
<fix>ONLY if the student made a real grammar, word-choice or naturalness mistake: "what they said" -> "better version", then a very short tip in Portuguese. Otherwise leave this empty.</fix>
${settings.style ? `Extra teacher instructions: ${settings.style}\n` : ''}${mat ? `Teaching material to draw from:\n${mat}` : ''}${settings.nothink === '1' && settings.provider !== 'openai' ? '\n/no_think' : ''}`;
}
