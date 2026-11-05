import type { Settings } from '../types';

export interface ChatMessagePayload {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function fetchModels(settings: Settings): Promise<string[]> {
  const url = `/api/llm/models`;
  const headers: Record<string, string> = {
    'x-base-url': settings.url,
  };
  if (settings.key) {
    headers['x-api-key'] = settings.key;
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Status ${res.status}: ${errorText.slice(0, 160)}`);
  }

  const json = await res.json();
  const list: Array<{ id?: string; name?: string }> = json.data || json.models || [];
  return list.map((m) => m.id || m.name || '').filter(Boolean);
}

export async function streamChatCompletion(
  messages: ChatMessagePayload[],
  settings: Settings,
  signal: AbortSignal,
  onDelta: (delta: string) => void
): Promise<string> {
  const url = `/api/llm/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-base-url': settings.url,
  };
  if (settings.key) {
    headers['x-api-key'] = settings.key;
  }

  const payload = {
    model: settings.model,
    temperature: 0.8,
    stream: true,
    messages,
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Modelo respondeu ${response.status}: ${text.slice(0, 160)}`);
  }

  if (!response.body) {
    throw new Error('Corpo da resposta vazio.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          const delta = parsed.choices?.[0]?.delta?.content || '';
          if (delta) {
            accumulated += delta;
            onDelta(delta);
          }
        } catch (e: any) {
          if (e.message && e.message.includes('Upstream error')) {
            throw e;
          }
          // Non-JSON delta line ignored
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return accumulated;
}
