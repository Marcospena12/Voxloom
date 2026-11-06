import type { CampaignPhase, CampaignQuestion, JudgeResult, Settings } from '../types';
import { buildJudgePrompt, parseJudgeResponse } from '../utils/campaign';

interface PhasesResponse {
  phases: CampaignPhase[];
}

export async function fetchCampaignPhases(): Promise<CampaignPhase[]> {
  const res = await fetch('/api/campaign/phases');
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Falha ao carregar a campanha (${res.status}): ${text.slice(0, 160)}`);
  }
  const data = (await res.json()) as PhasesResponse;
  if (!Array.isArray(data.phases)) {
    throw new Error('Resposta inválida da campanha: lista de fases ausente.');
  }
  return data.phases;
}

async function requestJudge(
  settings: Settings,
  prompt: string,
  signal?: AbortSignal
): Promise<string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-base-url': settings.url,
  };
  if (settings.key) {
    headers['x-api-key'] = settings.key;
  }

  const response = await fetch('/api/llm/chat/completions', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: settings.model,
      temperature: 0.1,
      stream: false,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are a JSON-only English grammar judge. Reply with a single JSON object and nothing else.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Juiz respondeu ${response.status}: ${text.slice(0, 160)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

/**
 * Calls the LLM judge in a separate low-temperature JSON request.
 * Retries once when the response is not valid JSON; returns null after that
 * so the UI can ask the student to repeat without counting an attempt.
 */
export async function judgeAnswer(
  settings: Settings,
  question: CampaignQuestion,
  answer: string,
  signal?: AbortSignal
): Promise<JudgeResult | null> {
  const noThink = settings.nothink === '1' && settings.provider !== 'openai';
  const prompt = buildJudgePrompt(question, answer, {
    level: settings.level,
    noThink,
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await requestJudge(settings, prompt, signal);
    const parsed = parseJudgeResponse(raw);
    if (parsed) return parsed;
  }

  return null;
}
