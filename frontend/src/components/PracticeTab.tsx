import React, { useEffect, useRef, useState } from 'react';
import { streamChatCompletion } from '../services/llm';
import type { ChatMessagePayload } from '../services/llm';
import { isIncompletePhrase, transcribeAudio } from '../services/stt';
import { speak, stopAudio } from '../services/tts';
import type { VadController } from '../services/vad';
import type {
  ChatMessage,
  Note,
  OrbState,
  Profile,
  Settings,
  WordConfidence,
} from '../types';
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
  const vadControllerRef = useRef<VadController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const accumulatedBrowserTextRef = useRef<string>('');
  const pendingSpeechRef = useRef<{
    text: string;
    words: WordConfidence[];
  } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Audio playback queue
  const audioQueueRef = useRef<Promise<void>>(Promise.resolve());

  const scrollToBottom = () => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, interim]);

  const generateMessageId = () => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  };

  const clearDebounceTimer = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const stopAll = () => {
    liveRef.current = false;
    busyRef.current = false;
    genRef.current += 1;
    clearDebounceTimer();
    accumulatedBrowserTextRef.current = '';
    pendingSpeechRef.current = null;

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

    if (vadControllerRef.current) {
      vadControllerRef.current.pause().catch(() => {});
    }

    stopAudio();
    audioQueueRef.current = Promise.resolve();
    setOrbState('idle');
    setInterim('');
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopAll();
      if (vadControllerRef.current) {
        vadControllerRef.current.destroy().catch(() => {});
        vadControllerRef.current = null;
      }
    };
  }, []);

  const handleOrbClick = () => {
    if (liveRef.current || busyRef.current) {
      stopAll();
      return;
    }

    liveRef.current = true;
    if (messages.length === 0) {
      const initialPrompt =
        '(The student just joined. Greet them warmly in English in one or two sentences and ask an engaging opening question in English to start the conversation.)';
      triggerAssistantResponse(initialPrompt, []);
    } else {
      startListening();
    }
  };

  const startListening = async () => {
    clearDebounceTimer();
    stopAudio();

    if (settings.stt === 'local') {
      await startLocalVadListening();
    } else {
      startBrowserRecognition();
    }
  };

  const startLocalVadListening = async () => {
    setOrbState('listening');
    setInterim(pendingSpeechRef.current ? `${pendingSpeechRef.current.text} …` : 'Ouvindo…');

    try {
      if (!vadControllerRef.current) {
        const { createVadListener } = await import('../services/vad');
        const vad = await createVadListener(settings, {
          onSpeechStart: () => {
            clearDebounceTimer();
            setOrbState('listening');
            setInterim(
              pendingSpeechRef.current
                ? `${pendingSpeechRef.current.text} …`
                : 'Ouvindo fala…'
            );
          },
          onSpeechEnd: async (audioBlob: Blob) => {
            if (!liveRef.current || busyRef.current) return;
            setOrbState('thinking');
            setInterim('Transcrevendo…');

            try {
              const res = await transcribeAudio(audioBlob, settings);
              const newText = res.text.trim();

              if (!newText || res.no_speech_prob > 0.6) {
                // If there's pending text, finalize it; otherwise continue listening
                if (pendingSpeechRef.current) {
                  const finalUtterance = pendingSpeechRef.current;
                  pendingSpeechRef.current = null;
                  sendUserMessage(
                    finalUtterance.text,
                    undefined,
                    finalUtterance.words
                  );
                } else {
                  setOrbState('listening');
                  setInterim('');
                }
                return;
              }

              // Combine with previously pending utterance if any
              let fullText = newText;
              let fullWords = res.words || [];

              if (pendingSpeechRef.current) {
                fullText = `${pendingSpeechRef.current.text} ${newText}`.trim();
                fullWords = [...pendingSpeechRef.current.words, ...(res.words || [])];
                pendingSpeechRef.current = null;
              }

              // Check if phrase sounds incomplete
              if (isIncompletePhrase(fullText)) {
                pendingSpeechRef.current = { text: fullText, words: fullWords };
                setInterim(`${fullText} …`);
                setOrbState('listening');

                // Wait extended silence before auto-submitting
                const waitTime = Math.max(
                  400,
                  settings.vadExtendedSilenceMs - settings.vadBaseSilenceMs
                );
                debounceTimerRef.current = window.setTimeout(() => {
                  if (pendingSpeechRef.current && liveRef.current && !busyRef.current) {
                    const toSend = pendingSpeechRef.current;
                    pendingSpeechRef.current = null;
                    sendUserMessage(toSend.text, undefined, toSend.words);
                  }
                }, waitTime);
              } else {
                sendUserMessage(fullText, undefined, fullWords);
              }
            } catch (err: any) {
              console.error('Erro na transcrição local:', err);
              setMessages((prev) => [
                ...prev,
                {
                  id: generateMessageId(),
                  role: 'error',
                  sayText: `Erro na transcrição Whisper: ${err.message}`,
                },
              ]);
              setOrbState('listening');
              setInterim('');
            }
          },
          onMisfire: () => {
            if (!pendingSpeechRef.current) {
              setInterim('');
            }
          },
        });
        vadControllerRef.current = vad;
      }

      await vadControllerRef.current.start();
    } catch (err: any) {
      console.error('Falha ao inicializar Silero VAD:', err);
      setMessages((prev) => [
        ...prev,
        {
          id: generateMessageId(),
          role: 'error',
          sayText: `Falha ao iniciar microfone com Silero VAD: ${err.message}`,
        },
      ]);
      liveRef.current = false;
      setOrbState('idle');
    }
  };

  const startBrowserRecognition = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessages((prev) => [
        ...prev,
        {
          id: generateMessageId(),
          role: 'error',
          sayText:
            'Este navegador não suporta reconhecimento Web Speech API. Use Chrome ou Edge, ou selecione o motor Local nas Configurações.',
        },
      ]);
      liveRef.current = false;
      setOrbState('idle');
      return;
    }

    const rec = new SpeechRecognition();
    recognitionRef.current = rec;
    rec.lang = settings.lang || 'en-US';
    rec.interimResults = true;

    let finalChunk = '';
    let confidence: number | null = null;

    rec.onresult = (e: any) => {
      let interimTranscript = '';
      for (let i = 0; i < e.results.length; i++) {
        const item = e.results[i];
        interimTranscript += item[0].transcript;
        if (item.isFinal) {
          finalChunk = item[0].transcript;
          confidence = item[0].confidence;
        }
      }

      const display = accumulatedBrowserTextRef.current
        ? `${accumulatedBrowserTextRef.current} ${interimTranscript}`.trim()
        : interimTranscript;
      setInterim(display);
    };

    rec.onerror = (e: any) => {
      console.warn('Erro Web Speech API:', e.error);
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
      recognitionRef.current = null;
      if (!liveRef.current || busyRef.current) {
        setOrbState('idle');
        return;
      }

      if (finalChunk.trim()) {
        accumulatedBrowserTextRef.current = accumulatedBrowserTextRef.current
          ? `${accumulatedBrowserTextRef.current} ${finalChunk.trim()}`
          : finalChunk.trim();
        finalChunk = '';
      }

      const currentText = accumulatedBrowserTextRef.current.trim();
      if (!currentText) {
        // Continue listening
        setTimeout(() => {
          if (liveRef.current && !busyRef.current) startBrowserRecognition();
        }, 150);
        return;
      }

      // Adaptive debounce for browser Web Speech
      const isInc = isIncompletePhrase(currentText);
      const delay = isInc
        ? settings.vadExtendedSilenceMs || 1500
        : settings.vadBaseSilenceMs || 800;

      clearDebounceTimer();
      debounceTimerRef.current = window.setTimeout(() => {
        if (liveRef.current && !busyRef.current && accumulatedBrowserTextRef.current) {
          const toSend = accumulatedBrowserTextRef.current;
          accumulatedBrowserTextRef.current = '';
          sendUserMessage(toSend, confidence);
        }
      }, delay);

      // Re-arm recognition while timer is ticking
      setTimeout(() => {
        if (liveRef.current && !busyRef.current && !recognitionRef.current) {
          try {
            startBrowserRecognition();
          } catch {
            // ignore
          }
        }
      }, 100);
    };

    setOrbState('listening');
    try {
      rec.start();
    } catch {
      // ignore
    }
  };

  const sendUserMessage = (
    text: string,
    confidence?: number | null,
    words?: WordConfidence[]
  ) => {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current) return;

    clearDebounceTimer();
    accumulatedBrowserTextRef.current = '';
    pendingSpeechRef.current = null;
    setInterim('');

    // Pause VAD while user message is being processed
    if (vadControllerRef.current) {
      vadControllerRef.current.pause().catch(() => {});
    }

    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      sayText: trimmed,
      words: words && words.length > 0 ? words : undefined,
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
            return speak(sentence, settings, (warning) => {
              setInterim(warning);
            });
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
            {settings.stt === 'local' ? (
              <div style={{ fontSize: '13px', marginTop: '6px', color: 'var(--mut)' }}>
                STT Local ativo com Whisper ({settings.sttModel}) e Silero VAD
              </div>
            ) : null}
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
