import React, { useEffect, useRef, useState } from 'react';
import { streamChatCompletion } from '../services/llm';
import type { ChatMessagePayload } from '../services/llm';
import { speak, stopAudio } from '../services/tts';
import type { ChatMessage, Note, OrbState, Profile, Settings } from '../types';
import { buildSystemPrompt, extractFix, extractSentences, sayOf } from '../utils/parser';

interface PracticeTabProps {
  settings: Settings;
  onUpdateSettings: (updater: (prev: Settings) => Settings) => void;
  profiles: Profile[];
  notes: Note[];
}

export const PracticeTab: React.FC<PracticeTabProps> = ({
  settings,
  onUpdateSettings,
  profiles,
  notes,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [interim, setInterim] = useState<string>('');
  const [inputText, setInputText] = useState<string>('');

  const liveRef = useRef<boolean>(false);
  const busyRef = useRef<boolean>(false);
  const genRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<any>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Audio queue promise chain
  const audioQueueRef = useRef<Promise<void>>(Promise.resolve());

  const scrollToBottom = () => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, interim]);

  const stopAll = () => {
    liveRef.current = false;
    busyRef.current = false;
    genRef.current += 1;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    stopAudio();
    audioQueueRef.current = Promise.resolve();
    setOrbState('idle');
    setInterim('');
  };

  const handleOrbClick = () => {
    if (liveRef.current || busyRef.current) {
      stopAll();
      return;
    }

    liveRef.current = true;
    if (messages.length === 0) {
      // Prompt initial greeting
      const initialPrompt = '(The student just joined. Greet them warmly in one or two sentences and start the conversation.)';
      triggerAssistantResponse(initialPrompt, []);
    } else {
      startListening();
    }
  };

  const startListening = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessages((prev) => [
        ...prev,
        {
          id: generateMessageId(),
          role: 'error',
          sayText: 'Este navegador não suporta reconhecimento de voz Web Speech API. Use Chrome ou Edge, ou digite.',
        },
      ]);
      liveRef.current = false;
      setOrbState('idle');
      return;
    }

    stopAudio();
    const rec = new SpeechRecognition();
    recognitionRef.current = rec;
    rec.lang = settings.lang || 'en-US';
    rec.interimResults = true;

    let finalTranscript = '';
    let confidence: number | null = null;

    rec.onresult = (e: any) => {
      let interimTranscript = '';
      for (let i = 0; i < e.results.length; i++) {
        const item = e.results[i];
        interimTranscript += item[0].transcript;
        if (item.isFinal) {
          finalTranscript = interimTranscript;
          confidence = item[0].confidence;
        }
      }
      setInterim(interimTranscript);
    };

    rec.onerror = (e: any) => {
      console.warn('Erro de reconhecimento:', e.error);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        liveRef.current = false;
        setMessages((prev) => [
          ...prev,
          {
            id: generateMessageId(),
            role: 'error',
            sayText: 'Permita o acesso ao microfone nas configurações do navegador.',
          },
        ]);
        setOrbState('idle');
      }
    };

    rec.onend = () => {
      setInterim('');
      recognitionRef.current = null;
      if (!liveRef.current) {
        setOrbState('idle');
        return;
      }

      if (finalTranscript.trim()) {
        sendUserMessage(finalTranscript.trim(), confidence);
      } else if (!busyRef.current) {
        // Keep listening
        setTimeout(() => {
          if (liveRef.current && !busyRef.current) {
            startListening();
          }
        }, 250);
      }
    };

    setOrbState('listening');
    try {
      rec.start();
    } catch (err) {
      console.warn('Não foi possível iniciar recognition:', err);
    }
  };

  const generateMessageId = () => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  };

  const sendUserMessage = (text: string, confidence?: number | null) => {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current) return;

    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      sayText: trimmed,
      meta: confidence ? `clareza da fala: ${Math.round(confidence * 100)}%` : undefined,
    };

    setMessages((prev) => [...prev, userMsg]);
    triggerAssistantResponse(trimmed, [...messages, userMsg]);
  };

  const triggerAssistantResponse = async (
    userText: string,
    historySnapshot: ChatMessage[]
  ) => {
    busyRef.current = true;
    setOrbState('thinking');
    const gen = ++genRef.current;
    const ac = new AbortController();
    abortControllerRef.current = ac;
    audioQueueRef.current = Promise.resolve();

    const assistantMsgId = generateMessageId();
    const outputTracker = { raw: '', hasCreatedMessage: false };
    const sentTracker = { index: 0 };

    const enqueueAudio = (sentence: string) => {
      audioQueueRef.current = audioQueueRef.current
        .then(() => {
          if (gen === genRef.current) {
            return speak(sentence, settings);
          }
        })
        .catch((err) => {
          console.error('Audio enqueue error:', err);
        });
    };

    const flushSentences = (sayContent: string, isFinal: boolean) => {
      const { sentences, nextIndex } = extractSentences(
        sayContent,
        sentTracker.index,
        isFinal
      );
      for (const sent of sentences) {
        enqueueAudio(sent);
      }
      sentTracker.index = nextIndex;
    };

    try {
      const systemPrompt = buildSystemPrompt(settings, notes);
      const conversationHistory: ChatMessagePayload[] = [
        { role: 'system', content: systemPrompt },
        ...historySnapshot.slice(-20).map((m) => ({
          role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
          content: m.rawText || m.sayText,
        })),
      ];

      // If userText wasn't in history yet (e.g. initial greeting prompt)
      if (
        conversationHistory[conversationHistory.length - 1]?.content !== userText
      ) {
        conversationHistory.push({ role: 'user', content: userText });
      }

      await streamChatCompletion(
        conversationHistory,
        settings,
        ac.signal,
        (delta) => {
          if (gen !== genRef.current) return;
          outputTracker.raw += delta;

          const { s } = sayOf(outputTracker.raw);
          if (s.trim()) {
            if (!outputTracker.hasCreatedMessage) {
              outputTracker.hasCreatedMessage = true;
              setOrbState('speaking');
              setMessages((prev) => [
                ...prev,
                {
                  id: assistantMsgId,
                  role: 'assistant',
                  sayText: s,
                  rawText: outputTracker.raw,
                },
              ]);
            } else {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMsgId
                    ? { ...msg, sayText: s, rawText: outputTracker.raw }
                    : msg
                )
              );
            }
            flushSentences(s, false);
          }
        }
      );

      // Finalize parsing and fixes
      let { s, c } = sayOf(outputTracker.raw);
      if (!s.trim()) {
        s = c.replace(/<fix>[\s\S]*$/, '').replace(/<\/?say>/g, '').trim();
      }
      const fix = extractFix(c);

      setMessages((prev) => {
        const exists = prev.some((m) => m.id === assistantMsgId);
        if (exists) {
          return prev.map((msg) =>
            msg.id === assistantMsgId
              ? { ...msg, sayText: s, fixText: fix, rawText: outputTracker.raw }
              : msg
          );
        }
        return [
          ...prev,
          {
            id: assistantMsgId,
            role: 'assistant',
            sayText: s,
            fixText: fix,
            rawText: outputTracker.raw,
          },
        ];
      });

      flushSentences(s, true);
      await audioQueueRef.current;
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setMessages((prev) => [
          ...prev,
          {
            id: generateMessageId(),
            role: 'error',
            sayText: err.message || 'Erro ao comunicar com o modelo.',
          },
        ]);
        liveRef.current = false;
      }
    } finally {
      if (gen === genRef.current) {
        busyRef.current = false;
        if (liveRef.current) {
          startListening();
        } else {
          setOrbState('idle');
        }
      }
    }
  };

  const handleProfileChange = (profileIndexStr: string) => {
    if (!profileIndexStr) return;
    const prof = profiles[parseInt(profileIndexStr, 10)];
    if (!prof) return;

    onUpdateSettings((prev) => ({
      ...prev,
      provider: prof.provider,
      url: prof.url,
      model: prof.model,
      key: prof.key,
    }));
  };

  const handleResetConversation = () => {
    stopAll();
    setMessages([]);
  };

  const orbText = {
    idle: 'Falar',
    listening: 'Ouvindo',
    thinking: 'Pensando',
    speaking: 'Parar',
  }[orbState];

  return (
    <section id="practice">
      <div id="ctl">
        <select
          aria-label="Perfil de modelo"
          defaultValue=""
          onChange={(e) => handleProfileChange(e.target.value)}
        >
          <option value="">Perfil…</option>
          {profiles.map((p, i) => (
            <option key={i} value={i}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Nível"
          value={settings.level}
          onChange={(e) =>
            onUpdateSettings((prev) => ({ ...prev, level: e.target.value }))
          }
        >
          <option>A1</option>
          <option>A2</option>
          <option>B1</option>
          <option>B2</option>
          <option>C1</option>
        </select>

        <select
          aria-label="Tema"
          value={settings.topic}
          onChange={(e) =>
            onUpdateSettings((prev) => ({ ...prev, topic: e.target.value }))
          }
        >
          <option>Free conversation</option>
          <option>Daily life</option>
          <option>Travel</option>
          <option>Work and career</option>
          <option>Job interview</option>
          <option>Movies and music</option>
          <option>Tech and gaming</option>
        </select>
      </div>

      <div id="chat" ref={chatScrollRef}>
        {messages.length === 0 ? (
          <div className="empty">
            <b>Vamos conversar?</b>
            Toque no botão, fale em inglês e a professora responde por voz.
            Correções aparecem em amarelo.
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`m ${m.role === 'user' ? 'me' : m.role === 'assistant' ? 'ai' : 'err'}`}
            >
              {m.sayText}
              {m.fixText && <div className="fix">{m.fixText}</div>}
              {m.meta && <div className="meta">{m.meta}</div>}
            </div>
          ))
        )}
      </div>

      <div id="dock">
        <div id="interim" aria-live="polite">
          {interim}
        </div>
        <button
          id="orb"
          className={orbState}
          aria-label="Iniciar ou parar conversa"
          onClick={handleOrbClick}
        >
          {orbText}
        </button>

        <div className="row">
          <input
            type="text"
            id="txt"
            placeholder="Ou digite aqui…"
            aria-label="Mensagem"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const text = inputText;
                setInputText('');
                sendUserMessage(text);
              }
            }}
          />
          <button
            className="btn"
            id="send"
            onClick={() => {
              const text = inputText;
              setInputText('');
              sendUserMessage(text);
            }}
          >
            Enviar
          </button>
        </div>

        <button
          className="btn"
          id="reset"
          style={{ border: 0, background: 'none', color: 'var(--mut)', fontSize: '13px' }}
          onClick={handleResetConversation}
        >
          Nova conversa
        </button>
      </div>
    </section>
  );
};
