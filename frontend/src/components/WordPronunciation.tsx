import React, { useEffect, useRef, useState } from 'react';
import { fetchWordIpa } from '../services/pronunciation';
import { playSample, stopSample } from '../services/tts';
import type { Settings } from '../types';
import { categoryLabel } from '../utils/pronunciation';

export interface WordHint {
  layer: 1 | 2;
  probability?: number;
  score?: number;
  tip?: string;
  category?: string;
  expectedIpa?: string;
  heardIpa?: string;
}

interface WordPronunciationProps {
  word: string;
  settings: Settings;
  hint: WordHint;
}

export const WordPronunciation: React.FC<WordPronunciationProps> = ({
  word,
  settings,
  hint,
}) => {
  const [open, setOpen] = useState(false);
  const [ipa, setIpa] = useState<string | null>(null);
  const [ipaError, setIpaError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [sampleError, setSampleError] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  const closePopover = () => {
    stopSample();
    setPlaying(false);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        closePopover();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePopover();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open || hint.layer === 2 || ipa !== null || ipaError) return;
    let cancelled = false;
    fetchWordIpa(word)
      .then((value) => {
        if (!cancelled) setIpa(value);
      })
      .catch(() => {
        if (!cancelled) setIpaError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, hint.layer, ipa, ipaError, word]);

  useEffect(() => {
    return () => stopSample();
  }, []);

  const handlePlay = async () => {
    if (playing) {
      stopSample();
      setPlaying(false);
      return;
    }
    setSampleError(false);
    setPlaying(true);
    const ok = await playSample(word, settings);
    if (!ok) setSampleError(true);
    setPlaying(false);
  };

  const label = categoryLabel(hint.category || '');
  const ipaText =
    hint.layer === 2
      ? hint.expectedIpa || 'IPA indisponível'
      : ipa || (ipaError ? 'IPA indisponível' : 'Carregando IPA…');
  const confidence =
    hint.layer === 1 && hint.probability !== undefined
      ? Math.round(hint.probability * 100)
      : null;

  return (
    <span
      className={`word-hint ${hint.layer === 2 ? 'word-hint-layer2' : 'word-hint-layer1'}`}
      ref={rootRef}
    >
      <button
        type="button"
        className="word-hint-trigger"
        aria-expanded={open}
        aria-label={`Ver pronúncia de ${word}`}
        onClick={() => {
          if (open) closePopover();
          else setOpen(true);
        }}
      >
        {word}
      </button>
      {open && (
        <span className="word-popover" role="group" aria-label={`Pronúncia de ${word}`}>
          <span className="word-popover-head">
            <span className="word-popover-title">{label}</span>
            {hint.layer === 2 && hint.score !== undefined && (
              <span className={`score-pill score-${hint.score >= 85 ? 'good' : hint.score >= 70 ? 'ok' : 'low'}`}>
                {hint.score}%
              </span>
            )}
          </span>
          <span className="word-popover-ipa">/{ipaText}/</span>
          {hint.layer === 2 && hint.heardIpa && hint.heardIpa !== hint.expectedIpa && (
            <span className="word-popover-heard">ouvi: /{hint.heardIpa}/</span>
          )}
          {hint.layer === 1 && confidence !== null && (
            <span className="word-popover-heard">confiança da fala: {confidence}%</span>
          )}
          {hint.tip && <span className="word-popover-tip">{hint.tip}</span>}
          {settings.tts === 'kokoro' ? (
            <span className="word-popover-actions">
              <button type="button" className="btn word-popover-btn" onClick={handlePlay}>
                {playing ? 'Parar' : 'Ouvir palavra'}
              </button>
              {sampleError && (
                <span className="word-popover-error">Áudio indisponível.</span>
              )}
            </span>
          ) : (
            <span className="word-popover-hint">Áudio da palavra disponível com Kokoro.</span>
          )}
        </span>
      )}
    </span>
  );
};
