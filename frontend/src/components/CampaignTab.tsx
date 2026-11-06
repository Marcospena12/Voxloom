import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CampaignErrorEntry,
  CampaignPhase,
  CampaignProgress,
  CampaignTask,
  JudgeResult,
  Settings,
} from '../types';
import { fetchCampaignPhases, judgeAnswer } from '../services/campaign';
import { transcribeAudio } from '../services/stt';
import { speak, stopAudio } from '../services/tts';
import type { VadController } from '../services/vad';
import {
  evaluateAttempt,
  flattenTasks,
  isTaskCompleted,
  isTaskUnlocked,
  mergeTaskResult,
  QUESTIONS_PER_TASK,
  starsForFirstTry,
} from '../utils/campaign';
import { loadCampaignProgress, saveCampaignProgress } from '../utils/storage';

interface CampaignTabProps {
  settings: Settings;
}

type View = 'map' | 'task' | 'summary';

interface SummaryState {
  stars: number;
  firstTryHits: number;
  errors: CampaignErrorEntry[];
}

const PRAISE = ['Nice!', 'Well done!', "That's right!"];

function praise(): string {
  return PRAISE[Math.floor(Math.random() * PRAISE.length)];
}

function renderStars(stars: number): string {
  const filled = Math.max(0, Math.min(3, stars));
  return '★'.repeat(filled) + '☆'.repeat(3 - filled);
}

export const CampaignTab: React.FC<CampaignTabProps> = ({ settings }) => {
  const [phases, setPhases] = useState<CampaignPhase[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [progress, setProgress] = useState<CampaignProgress>(loadCampaignProgress);

  const [view, setView] = useState<View>('map');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [showIntro, setShowIntro] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [firstTryHits, setFirstTryHits] = useState(0);
  const [errors, setErrors] = useState<CampaignErrorEntry[]>([]);
  const [answer, setAnswer] = useState('');
  const [submittedAnswer, setSubmittedAnswer] = useState('');
  const [lastResult, setLastResult] = useState<JudgeResult | null>(null);
  const [feedback, setFeedback] = useState('');
  const [judging, setJudging] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [showCorrection, setShowCorrection] = useState(false);
  const [summary, setSummary] = useState<SummaryState | null>(null);

  const settingsRef = useRef(settings);
  const vadRef = useRef<VadController | null>(null);
  const pendingErrorRef = useRef<CampaignErrorEntry | null>(null);
  const answerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    fetchCampaignPhases()
      .then((loaded) => {
        if (!cancelled) {
          setPhases(loaded);
          setLoadError('');
        }
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message || 'Falha ao carregar a campanha.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
      if (vadRef.current) {
        vadRef.current.destroy().catch(() => {});
        vadRef.current = null;
      }
    };
  }, []);

  const flatTasks = useMemo(() => flattenTasks(phases), [phases]);
  const activeEntry = useMemo(
    () => flatTasks.find((entry) => entry.task.id === activeTaskId) || null,
    [flatTasks, activeTaskId]
  );
  const activePhase = activeEntry?.phase || null;
  const activeTask = activeEntry?.task || null;
  const question = activeTask?.questions[questionIndex] || null;

  const say = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    stopAudio();
    await speak(trimmed, settingsRef.current, (warning) => setFeedback(warning));
  };

  const stopSpeaking = () => {
    stopAudio();
  };

  const pauseVad = async () => {
    if (!vadRef.current) return;
    try {
      await vadRef.current.pause();
    } catch {
      // ignore
    }
  };

  const resetTaskState = () => {
    setQuestionIndex(0);
    setAttempts(0);
    setFirstTryHits(0);
    setErrors([]);
    setAnswer('');
    setSubmittedAnswer('');
    setLastResult(null);
    setFeedback('');
    setJudging(false);
    setRecording(false);
    setTranscribing(false);
    setRevealed(false);
    setShowCorrection(false);
    setSummary(null);
    pendingErrorRef.current = null;
  };

  const startTask = (task: CampaignTask) => {
    stopSpeaking();
    void pauseVad();
    resetTaskState();
    setActiveTaskId(task.id);
    setView('task');
    setShowIntro(true);
  };

  const beginQuestions = () => {
    if (!activeTask) return;
    setShowIntro(false);
    void say(activeTask.questions[0].prompt);
  };

  const backToMap = () => {
    stopSpeaking();
    void pauseVad();
    setRecording(false);
    setView('map');
    setActiveTaskId(null);
    setShowIntro(false);
    setSummary(null);
  };

  const finishTask = (
    finalErrors: CampaignErrorEntry[],
    hits: number,
    speech: string
  ) => {
    if (!activeTask) return;
    const stars = starsForFirstTry(hits, QUESTIONS_PER_TASK);
    const next = mergeTaskResult(progress, activeTask.id, {
      firstTryHits: hits,
      stars,
      errors: finalErrors,
    });
    setProgress(next);
    saveCampaignProgress(next);
    setSummary({ stars, firstTryHits: hits, errors: finalErrors });
    setView('summary');
    setJudging(false);
    void say(speech);
  };

  const ensureVad = async (): Promise<VadController> => {
    if (vadRef.current) return vadRef.current;

    const { createVadListener } = await import('../services/vad');
    const vad = await createVadListener(settingsRef.current, {
      onSpeechStart: () => {
        setRecording(true);
        setFeedback('Ouvindo…');
      },
      onSpeechEnd: async (blob: Blob) => {
        setRecording(false);
        await pauseVad();
        setTranscribing(true);
        try {
          const res = await transcribeAudio(blob, settingsRef.current);
          const text = res.text.trim();
          setAnswer(text);
          setFeedback(
            text
              ? 'Transcrição pronta. Revise o texto e corrija qualquer erro que o reconhecimento tenha apagado.'
              : 'Não ouvi nada. Tente de novo.'
          );
          window.setTimeout(() => answerRef.current?.focus(), 0);
        } catch (err) {
          console.error('Falha ao transcrever resposta da campanha:', err);
          setFeedback('Não foi possível transcrever. Verifique o backend e tente de novo.');
        } finally {
          setTranscribing(false);
        }
      },
      onMisfire: () => {
        setRecording(false);
        setFeedback('Não ouvi fala suficiente. Tente de novo.');
        void pauseVad();
      },
      onError: (err) => {
        console.error('Erro no microfone da campanha:', err);
        setRecording(false);
        setFeedback('Falha no microfone. Verifique a permissão do navegador.');
      },
    });

    vadRef.current = vad;
    return vad;
  };

  const toggleRecording = async () => {
    if (recording) {
      setRecording(false);
      await pauseVad();
      return;
    }
    if (judging || transcribing || revealed) return;

    stopSpeaking();
    setFeedback('');
    try {
      const vad = await ensureVad();
      await vad.start();
      setRecording(true);
    } catch (err) {
      console.error('Falha ao iniciar gravação da campanha:', err);
      setRecording(false);
      setFeedback('Não foi possível acessar o microfone.');
    }
  };

  const handleSubmit = async () => {
    if (!question || !activeTask || judging || revealed) return;
    const studentAnswer = answer.trim();
    if (!studentAnswer) {
      setFeedback('Digite ou fale uma resposta antes de enviar.');
      return;
    }

    stopSpeaking();
    await pauseVad();
    setRecording(false);
    setJudging(true);
    setFeedback('');
    setSubmittedAnswer(studentAnswer);

    let result: JudgeResult | null = null;
    try {
      result = await judgeAnswer(settings, question, studentAnswer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'erro desconhecido';
      setFeedback(`Falha ao avaliar a resposta: ${message}. Tente novamente.`);
      setJudging(false);
      return;
    }

    const decision = evaluateAttempt(attempts, result, settings.campaignHintFirst);
    if (decision.action !== 'accept') {
      setAttempts(decision.attempts);
    }

    if (decision.action === 'ask-repeat') {
      setLastResult(null);
      setShowCorrection(false);
      setFeedback('Não consegui avaliar a resposta. Tente dizer de novo.');
      void say("Sorry, I didn't catch that. Please say it again.");
      setJudging(false);
      return;
    }

    if (decision.action === 'repeat') {
      setLastResult(null);
      setShowCorrection(false);
      setFeedback(result?.error_pt || 'Responda a pergunta feita.');
      void say(`Let's stay on the question. ${question.prompt}`);
      setJudging(false);
      return;
    }

    if (decision.action === 'accept') {
      const isFirstTry = attempts === 0;
      const newHits = firstTryHits + (isFirstTry ? 1 : 0);
      let newErrors = errors;
      if (!isFirstTry) {
        const errorEntry = pendingErrorRef.current || {
          questionId: question.id,
          prompt: question.prompt,
          studentAnswer,
          corrected: result?.corrected || question.model_answer,
          errorPt: result?.error_pt || '',
        };
        newErrors = [...errors, errorEntry];
        setErrors(newErrors);
      }
      pendingErrorRef.current = null;
      setFirstTryHits(newHits);
      setAttempts(0);
      setAnswer('');
      setSubmittedAnswer('');
      setLastResult(null);
      setShowCorrection(false);

      const nextIndex = questionIndex + 1;
      if (nextIndex >= activeTask.questions.length) {
        finishTask(
          newErrors,
          newHits,
          `${praise()} You finished this task with ${newHits} correct first tries.`
        );
      } else {
        setQuestionIndex(nextIndex);
        setFeedback(isFirstTry ? '✓ Correto de primeira!' : '✓ Correto!');
        void say(`${praise()} ${activeTask.questions[nextIndex].prompt}`);
        setJudging(false);
      }
      return;
    }

    const corrected = result?.corrected || question.model_answer;
    const errorEntry = pendingErrorRef.current || {
      questionId: question.id,
      prompt: question.prompt,
      studentAnswer,
      corrected,
      errorPt: result?.error_pt || '',
    };
    pendingErrorRef.current = errorEntry;
    setLastResult(result);

    if (decision.action === 'hint') {
      setShowCorrection(false);
      setFeedback(
        result?.error_pt
          ? `${result.error_pt} Dica: ${question.hint_pt}`
          : `Dica: ${question.hint_pt}`
      );
      setAnswer('');
      void say(`Not quite. Let's try again. ${question.prompt}`);
      setJudging(false);
      return;
    }

    if (decision.action === 'retry') {
      setShowCorrection(true);
      setFeedback(result?.error_pt || 'Quase. Tente novamente.');
      setAnswer('');
      void say(`Not quite. You can say: ${corrected}. Let's try again. ${question.prompt}`);
      setJudging(false);
      return;
    }

    // reveal: third wrong attempt, show the answer and let the student continue
    const newErrors = [...errors, errorEntry];
    pendingErrorRef.current = null;
    setErrors(newErrors);
    setAnswer('');
    setRevealed(true);
    setShowCorrection(true);
    setFeedback(result?.error_pt || 'Resposta incorreta.');
    void say(`The answer is: ${question.model_answer}.`);
    setJudging(false);
  };

  const continueAfterReveal = () => {
    if (!activeTask || !question) return;
    const nextIndex = questionIndex + 1;
    pendingErrorRef.current = null;
    setRevealed(false);
    setLastResult(null);
    setSubmittedAnswer('');
    setShowCorrection(false);
    setAttempts(0);

    if (nextIndex >= activeTask.questions.length) {
      finishTask(
        errors,
        firstTryHits,
        `${praise()} You finished this task with ${firstTryHits} correct first tries.`
      );
    } else {
      setQuestionIndex(nextIndex);
      setFeedback('');
      void say(activeTask.questions[nextIndex].prompt);
    }
  };

  const repeatTask = () => {
    if (activeTask) startTask(activeTask);
  };

  const currentTaskProgress = activeTask ? progress.tasks[activeTask.id] : undefined;

  if (loading) {
    return (
      <section id="campaign">
        <div className="campaign-shell">
          <p className="campaign-muted">Carregando campanha…</p>
        </div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section id="campaign">
        <div className="campaign-shell">
          <p className="campaign-error">{loadError}</p>
          <p className="campaign-muted">
            Verifique se o backend está rodando e se os arquivos
            backend/data/campaign/phase-*.json existem.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section id="campaign">
      <div className="campaign-shell">
        {view === 'map' && (
          <>
            <header className="campaign-head">
              <div>
                <h2>Campanha de gramática</h2>
                <p className="campaign-muted">
                  Tarefas curtas, uma pergunta por vez. Fale ou digite a resposta: o juiz
                  avalia apenas a gramática.
                </p>
              </div>
              {progress.reviewQueue.length > 0 && (
                <span className="campaign-pill">
                  Revisão: {progress.reviewQueue.length}
                </span>
              )}
            </header>

            {phases.map((phase) => (
              <div key={phase.id} className="campaign-phase">
                <div className="campaign-phase-head">
                  <h3>{phase.title}</h3>
                  <span className="campaign-grammar">{phase.grammar}</span>
                </div>
                <p className="campaign-muted">{phase.intro_pt}</p>
                <div className="campaign-tasks">
                  {phase.tasks.map((task) => {
                    const entry = progress.tasks[task.id];
                    const unlocked = isTaskUnlocked(phases, progress, task.id);
                    const completed = isTaskCompleted(entry);
                    return (
                      <button
                        key={task.id}
                        type="button"
                        className={`campaign-task ${unlocked ? '' : 'locked'} ${
                          completed ? 'done' : ''
                        }`}
                        disabled={!unlocked}
                        onClick={() => startTask(task)}
                      >
                        <span className="campaign-task-title">{task.title}</span>
                        <span className="campaign-task-meta">
                          {!unlocked
                            ? '🔒 Bloqueada'
                            : completed
                              ? `${renderStars(entry?.stars || 1)} ${entry?.bestFirstTry ?? 0}/8`
                              : 'Disponível'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}

        {view === 'task' && activeTask && activePhase && question && (
          <>
            <header className="campaign-head">
              <div>
                <button type="button" className="campaign-back" onClick={backToMap}>
                  ← Mapa
                </button>
                <h2>{activeTask.title}</h2>
                <p className="campaign-muted">
                  {activePhase.title} · {activeTask.grammar}
                </p>
              </div>
              <span className="campaign-pill">
                {Math.min(questionIndex + 1, activeTask.questions.length)}/
                {activeTask.questions.length}
              </span>
            </header>

            {showIntro ? (
              <div className="campaign-card campaign-intro">
                <h3>Antes de começar</h3>
                <p>{activeTask.intro_pt}</p>
                <p className="campaign-muted">
                  Alvo: {activeTask.grammar}. Responda com frases completas.
                </p>
                <p className="campaign-tip">
                  Recomendado: use o modo texto para focar na gramática. O
                  reconhecimento de voz pode apagar erros (por exemplo, ouvir
                  &quot;I goed&quot; e transcrever &quot;I go&quot;), então revise sempre a
                  transcrição antes de enviar.
                </p>
                <button type="button" className="btn pri" onClick={beginQuestions}>
                  Começar
                </button>
              </div>
            ) : (
              <>
                <div className="campaign-progress" aria-hidden="true">
                  <div
                    style={{
                      width: `${(questionIndex / activeTask.questions.length) * 100}%`,
                    }}
                  />
                </div>

                <div className="campaign-card campaign-question">
                  <div className="campaign-question-meta">
                    <span>
                      Pergunta {questionIndex + 1} de {activeTask.questions.length}
                    </span>
                    <span>Tentativa {Math.min(attempts + 1, 3)} de 3</span>
                  </div>
                  <p className="campaign-prompt">{question.prompt}</p>
                  <p className="campaign-target">Alvo: {question.target}</p>

                  <div className="campaign-orb-row">
                    <button
                      type="button"
                      className={`campaign-orb ${
                        recording ? 'recording' : transcribing ? 'thinking' : 'idle'
                      }`}
                      onClick={() => void toggleRecording()}
                      disabled={judging || transcribing || revealed}
                      aria-label="Responder por voz"
                    >
                      {recording ? 'Ouvindo' : transcribing ? 'Transcrevendo' : 'Falar'}
                    </button>
                    <span className="campaign-muted">
                      {recording
                        ? 'Fale agora…'
                        : transcribing
                          ? 'Transcrevendo sua resposta…'
                          : 'Toque no orb para responder por voz'}
                    </span>
                  </div>

                  <div className="campaign-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void say(question.prompt)}
                      disabled={recording || judging || revealed}
                    >
                      🔊 Ouvir de novo
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setRecording(false);
                        void pauseVad();
                        window.setTimeout(() => answerRef.current?.focus(), 0);
                      }}
                      disabled={judging || revealed}
                    >
                      ⌨️ Prefiro digitar
                    </button>
                  </div>

                  <label className="campaign-answer">
                    Sua resposta (revise a transcrição antes de enviar)
                    <textarea
                      ref={answerRef}
                      value={answer}
                      onChange={(e) => setAnswer(e.target.value)}
                      rows={3}
                      placeholder="Fale ou digite sua resposta em inglês…"
                      disabled={judging || recording || revealed}
                    />
                  </label>
                  <p className="campaign-muted campaign-transcript-note">
                    O reconhecimento de voz pode apagar erros de gramática. Se
                    preferir, digite a resposta para garantir que o juiz veja
                    exatamente o que você quis dizer.
                  </p>

                  <div className="campaign-actions">
                    <button
                      type="button"
                      className="btn pri"
                      onClick={() => void handleSubmit()}
                      disabled={
                        judging || transcribing || recording || revealed || !answer.trim()
                      }
                    >
                      {judging ? 'Avaliando…' : 'Enviar resposta'}
                    </button>
                    {transcribing && <span className="campaign-muted">Transcrevendo…</span>}
                  </div>

                  {feedback && <p className="campaign-feedback">{feedback}</p>}

                  {lastResult && submittedAnswer && showCorrection && !revealed && (
                    <div className="campaign-compare">
                      <div>
                        <b>Você disse</b>
                        <p>{submittedAnswer}</p>
                      </div>
                      <div>
                        <b>Melhor</b>
                        <p>{lastResult.corrected || question.model_answer}</p>
                      </div>
                      {lastResult.error_pt && (
                        <p className="campaign-tip">{lastResult.error_pt}</p>
                      )}
                    </div>
                  )}

                  {revealed && (
                    <div className="campaign-card campaign-reveal">
                      <h3>Resposta correta</h3>
                      <p className="campaign-model-answer">{question.model_answer}</p>
                      <p className="campaign-muted">
                        Este item foi adicionado à fila de revisão.
                      </p>
                      <button
                        type="button"
                        className="btn pri"
                        onClick={continueAfterReveal}
                      >
                        Próxima pergunta
                      </button>
                    </div>
                  )}
                </div>

                {currentTaskProgress && (
                  <p className="campaign-muted campaign-best">
                    Melhor resultado nesta tarefa: {renderStars(currentTaskProgress.stars)}{' '}
                    {currentTaskProgress.bestFirstTry}/{activeTask.questions.length}
                  </p>
                )}
              </>
            )}
          </>
        )}

        {view === 'summary' && summary && activeTask && (
          <div className="campaign-card campaign-summary">
            <h2>Tarefa concluída!</h2>
            <div className="campaign-stars">{renderStars(summary.stars)}</div>
            <p>
              {summary.firstTryHits} de {activeTask.questions.length} acertos de primeira.
            </p>

            {summary.errors.length === 0 ? (
              <p className="campaign-good">Nenhum erro para revisar. Excelente!</p>
            ) : (
              <>
                <h3>Para revisar</h3>
                <ul className="campaign-review-list">
                  {summary.errors.map((error) => (
                    <li key={error.questionId}>
                      <b>{error.prompt}</b>
                      <div>Você disse: {error.studentAnswer}</div>
                      <div>Melhor: {error.corrected}</div>
                      {error.errorPt && <div className="campaign-tip">{error.errorPt}</div>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <div className="campaign-actions">
              <button type="button" className="btn" onClick={repeatTask}>
                Repetir tarefa
              </button>
              <button type="button" className="btn pri" onClick={backToMap}>
                Voltar ao mapa
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
