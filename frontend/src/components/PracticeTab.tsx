import React, { useEffect, useRef, useState } from 'react';
import { streamChatCompletion } from '../services/llm';
import type { ChatMessagePayload } from '../services/llm';
import { assessPronunciation } from '../services/pronunciation';
import { isIncompletePhrase, transcribeAudio } from '../services/stt';
import { prefetchSentenceAudio, speak, stopAudio } from '../services/tts';
import type { VadController } from '../services/vad';
import type {
  ChatMessage,
  LatencyBreakdown,
  Note,
  OrbState,
  Profile,
  Settings,
  WordConfidence,
} from '../types';
import { applyBargeInToHistory } from '../utils/history';
import { buildSystemPrompt, extractFix, extractSentences, sayOf } from '../utils/parser';
import {
  isAssessedWord,
  issueForWord,
  mapWhisperWords,
  selectPronunciationHints,
  tokenizeDisplay,
} from '../utils/pronunciation';
import { LatencyPanel } from './LatencyPanel';
import { WordPronunciation } from './WordPronunciation';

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

  // Latency tracking state
  const [lastLatency, setLastLatency] = useState<LatencyBreakdown | null>(null);
  const [latencyHistory, setLatencyHistory] = useState<LatencyBreakdown[]>([]);
  const [showLatencyDebug, setShowLatencyDebug] = useState<boolean>(settings.debugLatency || false);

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

  // Barge-in sentence tracker for active assistant turn
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const spokenSentencesRef = useRef<string[]>([]);
  const currentFixTextRef = useRef<string | undefined>(undefined);

  // Latency measurement timestamps (performance.now)
  const latencyTimestampsRef = useRef<{
    vadEnd: number;
    sttEnd: number;
    firstToken: number;
    firstSentence: number;
    firstAudio: number;
  }>({
    vadEnd: 0,
    sttEnd: 0,
    firstToken: 0,
    firstSentence: 0,
    firstAudio: 0,
  });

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
    activeAssistantMsgIdRef.current = null;
    spokenSentencesRef.current = [];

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
      vadControllerRef.current.setBargeInMode(false);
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

  const triggerBargeIn = () => {
    if (!busyRef.current) return;
    console.log('⚡ Barge-in acionado pelo aluno!');

    // Abort pending assistant LLM request and stop playing audio immediately
    genRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopAudio();
    audioQueueRef.current = Promise.resolve();
    busyRef.current = false;

    // Truncate assistant message in history to only spoken sentences
    if (activeAssistantMsgIdRef.current) {
      const assistantId = activeAssistantMsgIdRef.current;
      const spoken = [...spokenSentencesRef.current];
      const fix = currentFixTextRef.current;
      setMessages((prev) => applyBargeInToHistory(prev, assistantId, spoken, fix));
      activeAssistantMsgIdRef.current = null;
      spokenSentencesRef.current = [];
    }

    setOrbState('interrupted');
    setTimeout(() => {
      if (liveRef.current && !busyRef.current) {
        setOrbState('listening');
      }
    }, 400);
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

            // If teacher is currently speaking and student starts speaking, handle barge-in
            if (busyRef.current) {
              triggerBargeIn();
            } else {
              setOrbState('listening');
              setInterim(
                pendingSpeechRef.current
                  ? `${pendingSpeechRef.current.text} …`
                  : 'Ouvindo fala…'
              );
            }
          },
          onSpeechEnd: async (audioBlob: Blob) => {
            if (!liveRef.current) return;

            // Mark VAD speech end timestamp for latency measurement
            const tVadEnd = performance.now();
            latencyTimestampsRef.current = {
              vadEnd: tVadEnd,
              sttEnd: 0,
              firstToken: 0,
              firstSentence: 0,
              firstAudio: 0,
            };

            setOrbState('thinking');
            setInterim('Transcrevendo…');

            try {
              const res = await transcribeAudio(audioBlob, settings);
              const tSttEnd = performance.now();
              latencyTimestampsRef.current.sttEnd = tSttEnd;

              const newText = res.text.trim();

              if (!newText || res.no_speech_prob > 0.6) {
                // Ignore background noise or empty speech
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
              const hadPending = Boolean(pendingSpeechRef.current);
              let fullText = newText;
              let fullWords = res.words || [];

              if (pendingSpeechRef.current) {
                fullText = `${pendingSpeechRef.current.text} ${newText}`.trim();
                fullWords = [...pendingSpeechRef.current.words, ...(res.words || [])];
                pendingSpeechRef.current = null;
              }

              // Check if phrase sounds incomplete (adaptive silence)
              if (isIncompletePhrase(fullText)) {
                pendingSpeechRef.current = { text: fullText, words: fullWords };
                setInterim(`${fullText} …`);
                setOrbState('listening');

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
                sendUserMessage(
                  fullText,
                  undefined,
                  fullWords,
                  hadPending ? undefined : audioBlob
                );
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
        setTimeout(() => {
          if (liveRef.current && !busyRef.current) startBrowserRecognition();
        }, 150);
        return;
      }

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

  const assessUserPronunciation = async (
    messageId: string,
    audioBlob: Blob,
    text: string
  ) => {
    try {
      const assessment = await assessPronunciation(
        audioBlob,
        text,
        'conversation',
        true
      );
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId
            ? {
                ...msg,
                pronunciation: assessment.reliable ? assessment : undefined,
                pronunciationPending: false,
              }
            : msg
        )
      );
    } catch (err) {
      console.warn('Falha ao avaliar pronúncia da conversa:', err);
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId ? { ...msg, pronunciationPending: false } : msg
        )
      );
    }
  };

  const sendUserMessage = (
    text: string,
    confidence?: number | null,
    words?: WordConfidence[],
    audioBlob?: Blob
  ) => {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current) return;

    clearDebounceTimer();
    accumulatedBrowserTextRef.current = '';
    pendingSpeechRef.current = null;
    setInterim('');

    const shouldAssess = Boolean(
      audioBlob &&
        settings.pronunciation &&
        settings.pronunciationMode === 'phoneme'
    );

    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      sayText: trimmed,
      words: words && words.length > 0 ? words : undefined,
      meta: confidence ? `clareza da fala: ${Math.round(confidence * 100)}%` : undefined,
      pronunciationPending: shouldAssess,
    };

    setMessages((prev) => [...prev, userMsg]);
    if (shouldAssess && audioBlob) {
      void assessUserPronunciation(userMsg.id, audioBlob, trimmed);
    }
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
    activeAssistantMsgIdRef.current = assistantMsgId;
    spokenSentencesRef.current = [];
    currentFixTextRef.current = undefined;

    const outputTracker = { raw: '', hasCreatedMessage: false };
    const sentTracker = { index: 0, firstSentenceRecorded: false, isFirstDelta: true };

    // Keep VAD listening with higher threshold during playback to allow barge-in
    if (vadControllerRef.current) {
      vadControllerRef.current.setBargeInMode(true);
      if (!vadControllerRef.current.isListening()) {
        vadControllerRef.current.start().catch(() => {});
      }
    }

    const enqueueAudio = (sentence: string, nextSentenceToPreload?: string) => {
      // Pre-synthesize the next sentence in the background while this one plays
      if (nextSentenceToPreload) {
        prefetchSentenceAudio(nextSentenceToPreload, settings);
      }

      audioQueueRef.current = audioQueueRef.current
        .then(() => {
          if (gen === genRef.current) {
            return speak(
              sentence,
              settings,
              (warning) => {
                setInterim(warning);
              },
              () => {
                // onAudioStart: track spoken sentence and calculate latency breakdown
                if (gen === genRef.current) {
                  spokenSentencesRef.current.push(sentence);

                  if (latencyTimestampsRef.current.firstAudio === 0) {
                    const tAudio = performance.now();
                    latencyTimestampsRef.current.firstAudio = tAudio;

                    const ts = latencyTimestampsRef.current;
                    if (ts.vadEnd > 0) {
                      const breakdown: LatencyBreakdown = {
                        vadEndToSttEndMs: Math.round(Math.max(0, ts.sttEnd - ts.vadEnd)),
                        sttEndToFirstTokenMs: Math.round(Math.max(0, ts.firstToken - ts.sttEnd)),
                        firstTokenToFirstSentenceMs: Math.round(Math.max(0, ts.firstSentence - ts.firstToken)),
                        firstSentenceToFirstAudioMs: Math.round(Math.max(0, ts.firstAudio - ts.firstSentence)),
                        totalLatencyMs: Math.round(Math.max(0, ts.firstAudio - ts.vadEnd)),
                        timestamp: Date.now(),
                      };
                      setLastLatency(breakdown);
                      setLatencyHistory((prev) => [...prev.slice(-19), breakdown]);
                    }
                  }
                }
              }
            );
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

      for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i];
        const nextSentence = sentences[i + 1];

        // Track when first complete sentence is formed
        if (!sentTracker.firstSentenceRecorded) {
          sentTracker.firstSentenceRecorded = true;
          latencyTimestampsRef.current.firstSentence = performance.now();
        }

        enqueueAudio(sentence, nextSentence);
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

          if (sentTracker.isFirstDelta) {
            sentTracker.isFirstDelta = false;
            latencyTimestampsRef.current.firstToken = performance.now();
          }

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
      currentFixTextRef.current = fix;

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
        activeAssistantMsgIdRef.current = null;

        // Reset VAD barge-in threshold back to standard sensitivity
        if (vadControllerRef.current) {
          vadControllerRef.current.setBargeInMode(false);
        }

        // Hands-free continuous cycle: naturally return to listening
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
    setLastLatency(null);
    setLatencyHistory([]);
  };

  const renderUserText = (message: ChatMessage) => {
    if (
      !settings.pronunciation ||
      (!message.words?.length && !message.pronunciation)
    ) {
      return message.sayText;
    }

    const tokens = tokenizeDisplay(message.sayText);
    const matched = mapWhisperWords(message.sayText, message.words || []);
    const hintIndices = new Set(
      selectPronunciationHints(message.words || [], 2).map(
        (hint) => hint.wordIndex
      )
    );

    return tokens.map((token, index) => {
      if (token.wordIndex === null) {
        return (
          <React.Fragment key={`text-${index}`}>{token.text}</React.Fragment>
        );
      }

      const wordIndex = token.wordIndex;
      const issue = issueForWord(message.pronunciation, wordIndex);
      if (issue) {
        return (
          <WordPronunciation
            key={`word-${index}`}
            word={token.text}
            settings={settings}
            hint={{
              layer: 2,
              score: issue.score,
              tip: issue.tip,
              category: issue.category,
              expectedIpa: issue.expectedIpa,
              heardIpa: issue.heardIpa,
            }}
          />
        );
      }

      if (isAssessedWord(message.pronunciation, wordIndex)) {
        return (
          <React.Fragment key={`word-${index}`}>{token.text}</React.Fragment>
        );
      }

      const match = matched.get(wordIndex);
      if (match && hintIndices.has(match.sourceIndex)) {
        return (
          <WordPronunciation
            key={`word-${index}`}
            word={token.text}
            settings={settings}
            hint={{
              layer: 1,
              probability: match.confidence.probability,
            }}
          />
        );
      }

      return (
        <React.Fragment key={`word-${index}`}>{token.text}</React.Fragment>
      );
    });
  };

  const orbText = {
    idle: 'Falar',
    listening: 'Ouvindo',
    thinking: 'Pensando',
    speaking: 'Parar',
    interrupted: 'Interrompido',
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
            <div style={{ fontSize: '12px', marginTop: '8px', color: 'var(--mut)', fontStyle: 'italic' }}>
              💡 Dica: Fones de ouvido são recomendados para evitar eco e auto-interrupção (barge-in).
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`m ${m.role === 'user' ? 'me' : m.role === 'assistant' ? 'ai' : 'err'}`}
            >
              {m.role === 'user' ? renderUserText(m) : m.sayText}
              {m.fixText && <div className="fix">{m.fixText}</div>}
              {m.meta && <div className="meta">{m.meta}</div>}
              {m.pronunciationPending && (
                <div className="meta">avaliando pronúncia…</div>
              )}
              {m.pronunciation?.reliable && (
                <div className="meta">pronúncia: {m.pronunciation.overallScore}%</div>
              )}
            </div>
          ))
        )}
      </div>

      <LatencyPanel
        lastLatency={lastLatency}
        history={latencyHistory}
        visible={showLatencyDebug}
        onClose={() => setShowLatencyDebug(false)}
      />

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

        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
          <button
            className="btn"
            id="reset"
            style={{ border: 0, background: 'none', color: 'var(--mut)', fontSize: '13px' }}
            onClick={handleResetConversation}
          >
            Nova conversa
          </button>

          <button
            type="button"
            className="btn"
            style={{ border: 0, background: 'none', color: 'var(--mut)', fontSize: '12px' }}
            onClick={() => setShowLatencyDebug((prev) => !prev)}
          >
            {showLatencyDebug ? '⚡ Ocultar latência' : '⚡ Painel de latência'}
          </button>
        </div>
      </div>
    </section>
  );
};
