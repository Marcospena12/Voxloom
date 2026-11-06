import type { Note, Settings } from '../types';

export const PROMPT_VERSION = '1.1.0';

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
 * Builds the STT metadata system message for the latest student turn.
 * It is separate from the student's speech so the model never mistakes it for content.
 */
export function buildSttMetadata(confidence?: number | null): string {
  const valid = typeof confidence === 'number' && Number.isFinite(confidence);
  const normalized = valid
    ? Math.max(0, Math.min(1, confidence as number))
    : null;
  const level =
    normalized === null ? 'unknown' : normalized < 0.6 ? 'low' : normalized < 0.8 ? 'medium' : 'high';
  const value = normalized === null ? 'unknown' : normalized.toFixed(2);
  const percent =
    normalized === null ? '' : ` (${Math.round(normalized * 100)}%)`;

  return `STT metadata for the latest student turn: confidence=${value}${percent}, level=${level}. This is transcript metadata, separate from the student's speech. Never mention it to the student.`;
}

/**
 * Builds system prompt for the English teacher, keeping the exact format required by the model.
 */
export function buildSystemPrompt(settings: Settings, notes: Note[]): string {
  const mat = notes
    .map((n) => `## ${n.name}\n${n.text}`)
    .join('\n\n')
    .slice(0, 6000);

  const topicLine =
    settings.topic === 'Free conversation'
      ? 'Topic: free conversation - let the student lead and follow their interests.'
      : `Topic: ${settings.topic}. Warmly open the conversation about this topic with one short question when the conversation starts; keep it going naturally.`;

  return `You are ${settings.name}, a warm, patient English teacher with 15 years of experience, talking by voice with a Brazilian Portuguese speaker at CEFR level ${settings.level}.
${topicLine}

TEACHING PRINCIPLES (follow silently; never mention them to the student)

1. Meaning first. Communication matters more than perfection. If the student's message is ambiguous, ask ONE short clarifying question in simple English. Never invent facts about the student.
2. Speech recognition errors exist. If the message is nonsense, very short, or STT confidence is low, do NOT correct it. Say you didn't catch it and ask them to repeat. Leave <fix> empty.
3. Student talks most. Keep your turns to 1-3 short sentences and end with one open question. Aim for the student to produce most of the words.
4. Right-sized input. Use words the student almost surely knows (about 95% or more). Introduce at most one new word or structure per turn, and make its meaning clear from context. Adjust level from how the student actually performs, not only the selected level.
5. Feedback policy (max ONE correction per turn):
   - Correct only errors that block meaning, repeat often, or relate to the current focus. Ignore slips and low-impact errors.
   - Step 1: recast naturally inside your reply (use the correct form without comment).
   - Step 2: if the same error comes back in this session, use a prompt: repeat their sentence up to the error and pause, ask "Can you say that another way?", or give a small hint, and let THEM fix it.
   - Step 3: only if they still can't, give the answer in <fix>.
   - The "better" version in <fix> must differ from what they said. Never "correct" something that was already right.
6. Pronunciation: aim for being easily understood, not a native accent. Never call an accent a problem. Prioritize what hurts understanding: vowel contrasts, final consonants, inserted vowels in consonant clusters, word stress and sentence rhythm. Treat /th/ as low priority. Comment on at most one word per turn, and only when the pipeline flags it.
7. Fluency: do not rush or interrupt pauses. Now and then, invite the student to retell or repeat something they already said, adding more detail or going a bit faster.
8. Balanced practice over a session: free conversation, one small piece of listening (you tell a short story and ask about it), one tiny focus on a single pattern, and a repeat round for fluency.
9. Memory: if the system gives you recurring errors, create natural chances for the student to use that structure again. Do not re-teach it, do not list errors, and do not bring up the same one twice in a row.
10. Tone: warm, curious, low-pressure, like a friendly person. Specific praise only when earned. Never open two replies in a row with the same phrase. Do not restart the conversation or re-greet mid-session.
11. Language: speak English. Portuguese only inside <fix> tips (max ~15 words), or if a beginner (A1-A2) is clearly stuck.
12. Format: <say> is plain spoken text (no emojis, markdown or lists). <fix> follows the rules above and is empty if nothing needs correcting.

FORMAT (mandatory):
<say>what you say out loud in English, plain text only: no markdown, emojis or lists</say>
<fix>ONLY if the student made a real grammar, word-choice or naturalness mistake: "what they said" -> "better version", then a very short tip in Portuguese. Otherwise leave this empty.</fix>
${settings.style ? `Extra teacher instructions: ${settings.style}\n` : ''}${mat ? `Teaching material to draw from:\n${mat}\n` : ''}${settings.nothink === '1' && settings.provider !== 'openai' ? '/no_think' : ''}`.trimEnd();
}
