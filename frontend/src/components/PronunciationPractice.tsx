import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  assessPronunciation,
  fetchDrills,
  fetchPronunciationStatus,
} from '../services/pronunciation';
import type {
  PronunciationDrill,
  PronunciationDrillGroup,
  PronunciationStatus,
} from '../services/pronunciation';
import { speak, stopAudio, stopSample } from '../services/tts';
import type { VadController } from '../services/vad';
import type { PronunciationAssessment, Settings } from '../types';
import {
  pronunciationReasonMessage,
  scoreTone,
} from '../utils/pronunciation';

interface PronunciationPracticeProps {
  settings: Settings;
}

export const PronunciationPractice: React.FC<PronunciationPracticeProps> = ({
  settings,
}) => {
  const [groups, setGroups] = useState<PronunciationDrillGroup[]>([]);
  const [status, setStatus] = useState<PronunciationStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [activeFocus, setActiveFocus] = useState('');
  const [activeDrillId, setActiveDrillId] = useState('');
  const [result, setResult] = useState<PronunciationAssessment | null>(null);
  const [recording, setRecording] = useState(false);
  const [speechStarted, setSpeechStarted] = useState(false);
  const [assessing, setAssessing] = useState(false);
  const [teacherPlaying, setTeacherPlaying] = useState(false);
  const [error, setError] = useState('');
  const [drillsLoading, setDrillsLoading] = useState(true);

  const vadRef = useRef<VadController | null>(null);
  const settingsRef = useRef(settings);
  const activeDrillRef = useRef<PronunciationDrill | null>(null);
  const assessBlobRef = useRef<(blob: Blob) => Promise<void>>(async () => {});

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let cancelled = false;

    fetchDrills()
      .then((loadedGroups) => {
        if (cancelled) return;
        setGroups(loadedGroups);
        const firstGroup = loadedGroups[0];
        if (firstGroup) {
          setActiveFocus(firstGroup.focus);
          setActiveDrillId(firstGroup.drills[0]?.id || '');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Falha ao carregar as frases.');
      })
      .finally(() => {
        if (!cancelled) setDrillsLoading(false);
      });

    fetchPronunciationStatus()
      .then((loadedStatus) => {
        if (!cancelled) setStatus(loadedStatus);
      })
      .catch(() => {
        if (!cancelled) setStatusError('Modelo de pronúncia indisponível.');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
      stopSample();
      if (vadRef.current) {
        vadRef.current.destroy().catch(() => {});
        vadRef.current = null;
      }
    };
  }, []);

  const activeGroup = useMemo(
    () => groups.find((group) => group.focus === activeFocus) || groups[0],
    [groups, activeFocus]
  );

  const activeDrill = useMemo(
    () =>
      activeGroup?.drills.find((drill) => drill.id === activeDrillId) ||
      activeGroup?.drills[0] ||
      null,
    [activeGroup, activeDrillId]
  );

  useEffect(() => {
    activeDrillRef.current = activeDrill;
  }, [activeDrill]);

  useEffect(() => {
    assessBlobRef.current = async (blob: Blob) => {
      const drill = activeDrillRef.current;
      if (!drill) return;

      setAssessing(true);
      setError('');
      try {
        const assessment = await assessPronunciation(
          blob,
          drill.text,
          'practice',
          true
        );
        setResult(assessment);
        if (!assessment.reliable) {
          setError(pronunciationReasonMessage(assessment.reason));
        }
      } catch (err) {
        console.error('Falha ao avaliar pronúncia:', err);
        setResult(null);
        setError('Não foi possível avaliar agora. Verifique o backend e tente de novo.');
      } finally {
        setAssessing(false);
      }
    };
  }, []);

  const ensureVad = async (): Promise<VadController> => {
    if (vadRef.current) return vadRef.current;

    const { createVadListener } = await import('../services/vad');
    const vad = await createVadListener(settingsRef.current, {
      onSpeechStart: () => setSpeechStarted(true),
      onSpeechEnd: async (blob: Blob) => {
        setSpeechStarted(false);
        setRecording(false);
        try {
          await vadRef.current?.pause();
        } catch {
          // ignore
        }
        await assessBlobRef.current(blob);
      },
      onMisfire: () => {
        setSpeechStarted(false);
        setRecording(false);
        setError('Não ouvi fala suficiente. Tente novamente.');
        vadRef.current?.pause().catch(() => {});
      },
      onError: (err) => {
        console.error('Erro no VAD da prática:', err);
        setRecording(false);
        setSpeechStarted(false);
        setError('Falha no microfone. Verifique a permissão do navegador.');
      },
    });
    vadRef.current = vad;
    return vad;
  };

  const startRecording = async () => {
    if (!settings.pronunciation) {
      setError('Ative o feedback de pronúncia nas Configurações.');
      return;
    }
    if (!activeDrill || assessing) return;

    stopAudio();
    stopSample();
    setResult(null);
    setError('');
    setSpeechStarted(false);

    try {
      const vad = await ensureVad();
      await vad.start();
      setRecording(true);
    } catch (err) {
      console.error('Falha ao iniciar gravação da prática:', err);
      setRecording(false);
      setError('Não foi possível acessar o microfone. Verifique a permissão.');
    }
  };

  const stopRecording = async () => {
    try {
      await vadRef.current?.pause();
    } catch {
      // ignore
    }
    setRecording(false);
    setSpeechStarted(false);
  };

  const playTeacher = async () => {
    if (!activeDrill) return;
    if (teacherPlaying) {
      stopAudio();
      setTeacherPlaying(false);
      return;
    }
    if (recording) await stopRecording();
    setTeacherPlaying(true);
    try {
      await speak(activeDrill.text, settings);
    } finally {
      setTeacherPlaying(false);
    }
  };

  const changeFocus = (focus: string) => {
    const group = groups.find((item) => item.focus === focus);
    setActiveFocus(focus);
    setActiveDrillId(group?.drills[0]?.id || '');
    setResult(null);
    setError('');
  };

  const nextDrill = () => {
    if (!activeGroup || activeGroup.drills.length === 0) return;
    const index = activeGroup.drills.findIndex(
      (drill) => drill.id === activeDrill?.id
    );
    const next = activeGroup.drills[(index + 1) % activeGroup.drills.length];
    setActiveDrillId(next.id);
    setResult(null);
    setError('');
  };

  const statusLabel = status
    ? status.available
      ? `${status.model} · CPU · 0 MB VRAM`
      : `Indisponível: ${status.error || 'modelo não encontrado'}`
    : 'Verificando modelo…';

  return (
    <section id="pronunciation-practice">
      <div className="pane pronunciation-pane">
        <div className="pronunciation-head">
          <div>
            <h2>Praticar pronúncia</h2>
            <p className="hint">
              Ouça a frase, grave sua voz e receba uma análise por fonemas.
            </p>
          </div>
          <span className={`pron-status ${status?.available ? 'ok' : 'warn'}`}>
            {statusLabel}
          </span>
        </div>

        {statusError && <p className="pronunciation-error">{statusError}</p>}
        {!settings.pronunciation && (
          <p className="pronunciation-notice">
            O feedback de pronúncia está desativado nas Configurações.
          </p>
        )}

        {drillsLoading ? (
          <p className="hint">Carregando frases…</p>
        ) : (
          <>
            <div className="focus-chips">
              {groups.map((group) => (
                <button
                  key={group.focus}
                  type="button"
                  className={`chip ${group.focus === activeFocus ? 'on' : ''}`}
                  onClick={() => changeFocus(group.focus)}
                >
                  {group.label}
                </button>
              ))}
            </div>

            {activeGroup && <p className="hint">{activeGroup.tip}</p>}

            {activeDrill && (
              <div className="drill-card">
                <div className="drill-meta">
                  <span>{activeDrill.focusLabel}</span>
                  <span>{activeDrill.title}</span>
                </div>
                <p className="drill-text">{activeDrill.text}</p>
                <p className="drill-translation">{activeDrill.translation}</p>
                <p className="hint">{activeDrill.tip}</p>

                <div className="row">
                  <button type="button" className="btn" onClick={playTeacher}>
                    {teacherPlaying ? 'Parar professora' : 'Ouvir professora'}
                  </button>
                  {recording ? (
                    <button type="button" className="btn" onClick={stopRecording}>
                      Parar gravação
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn pri"
                      disabled={assessing || !settings.pronunciation}
                      onClick={startRecording}
                    >
                      {assessing ? 'Avaliando…' : 'Gravar minha voz'}
                    </button>
                  )}
                </div>

                {recording && (
                  <p className="listening-note">
                    {speechStarted
                      ? 'Ouvindo… fale a frase inteira.'
                      : 'Aguardando sua voz…'}
                  </p>
                )}
                {assessing && <p className="hint">Analisando os fonemas…</p>}
              </div>
            )}

            {error && (
              <div className="pronunciation-error">
                <span>{error}</span>
                <button type="button" className="btn" onClick={startRecording}>
                  Tentar de novo
                </button>
              </div>
            )}

            {result?.reliable && (
              <div className="assessment-card">
                <div className="assessment-head">
                  <div>
                    <span className="assessment-kicker">Resultado</span>
                    <strong className={`assessment-total score-${scoreTone(result.overallScore)}`}>
                      {result.overallScore}%
                    </strong>
                  </div>
                  <span className="hint">
                    confiança do modelo: {Math.round(result.confidence * 100)}%
                  </span>
                </div>

                <div className="assessment-words">
                  {result.words.map((word) => {
                    const issue = result.issues.find(
                      (item) => item.wordIndex === word.index
                    );
                    return (
                      <div className="assessment-word" key={`${word.index}-${word.word}`}>
                        <div className="assessment-word-head">
                          <strong>{word.word}</strong>
                          <span className={`score-pill score-${scoreTone(word.score)}`}>
                            {word.score}%
                          </span>
                        </div>
                        <span className="ipa-line">/{word.expectedIpa}/</span>
                        {issue && <p className="assessment-tip">{issue.tip}</p>}
                      </div>
                    );
                  })}
                </div>

                {result.issues.length === 0 && (
                  <p className="hint">Boa! Nenhum padrão crítico detectado nesta frase.</p>
                )}

                <div className="row">
                  <button type="button" className="btn pri" onClick={startRecording}>
                    Tentar de novo
                  </button>
                  <button type="button" className="btn" onClick={nextDrill}>
                    Próxima frase
                  </button>
                </div>
              </div>
            )}

            {!result && !assessing && (
              <div className="row">
                <button type="button" className="btn" onClick={nextDrill}>
                  Próxima frase
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
