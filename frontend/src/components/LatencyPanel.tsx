import React from 'react';
import type { LatencyBreakdown } from '../types';

interface LatencyPanelProps {
  lastLatency: LatencyBreakdown | null;
  history: LatencyBreakdown[];
  visible: boolean;
  onClose: () => void;
}

export const LatencyPanel: React.FC<LatencyPanelProps> = ({
  lastLatency,
  history,
  visible,
  onClose,
}) => {
  if (!visible) return null;

  const validEntries = history.filter((h) => h.totalLatencyMs > 0);
  const avgTotal =
    validEntries.length > 0
      ? Math.round(
          validEntries.reduce((acc, curr) => acc + curr.totalLatencyMs, 0) /
            validEntries.length
        )
      : 0;

  const avgStt =
    validEntries.length > 0
      ? Math.round(
          validEntries.reduce((acc, curr) => acc + curr.vadEndToSttEndMs, 0) /
            validEntries.length
        )
      : 0;

  const avgTtft =
    validEntries.length > 0
      ? Math.round(
          validEntries.reduce((acc, curr) => acc + curr.sttEndToFirstTokenMs, 0) /
            validEntries.length
        )
      : 0;

  const avgFirstSentence =
    validEntries.length > 0
      ? Math.round(
          validEntries.reduce(
            (acc, curr) => acc + curr.firstTokenToFirstSentenceMs,
            0
          ) / validEntries.length
        )
      : 0;

  const avgTts =
    validEntries.length > 0
      ? Math.round(
          validEntries.reduce(
            (acc, curr) => acc + curr.firstSentenceToFirstAudioMs,
            0
          ) / validEntries.length
        )
      : 0;

  return (
    <div
      style={{
        background: 'var(--card)',
        border: '1px solid var(--bd)',
        borderRadius: '12px',
        padding: '12px 16px',
        margin: '8px 20px',
        fontSize: '13px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ color: 'var(--tx)' }}>⚡ Medidor de Latência (Debug)</b>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'none',
            border: 0,
            cursor: 'pointer',
            color: 'var(--mut)',
            fontWeight: 'bold',
          }}
        >
          ✕
        </button>
      </div>

      {lastLatency ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px', textAlign: 'center' }}>
          <div style={{ padding: '6px', background: 'var(--me)', borderRadius: '6px' }}>
            <div style={{ color: 'var(--mut)', fontSize: '11px' }}>1. STT (Whisper)</div>
            <b>{lastLatency.vadEndToSttEndMs} ms</b>
          </div>
          <div style={{ padding: '6px', background: 'var(--me)', borderRadius: '6px' }}>
            <div style={{ color: 'var(--mut)', fontSize: '11px' }}>2. TTFT (LLM)</div>
            <b>{lastLatency.sttEndToFirstTokenMs} ms</b>
          </div>
          <div style={{ padding: '6px', background: 'var(--me)', borderRadius: '6px' }}>
            <div style={{ color: 'var(--mut)', fontSize: '11px' }}>3. 1ª Frase</div>
            <b>{lastLatency.firstTokenToFirstSentenceMs} ms</b>
          </div>
          <div style={{ padding: '6px', background: 'var(--me)', borderRadius: '6px' }}>
            <div style={{ color: 'var(--mut)', fontSize: '11px' }}>4. 1º Áudio TTS</div>
            <b>{lastLatency.firstSentenceToFirstAudioMs} ms</b>
          </div>
          <div
            style={{
              padding: '6px',
              background: lastLatency.totalLatencyMs <= 2200 ? 'var(--ac)' : 'var(--fix)',
              color: lastLatency.totalLatencyMs <= 2200 ? 'var(--acx)' : 'var(--fixt)',
              borderRadius: '6px',
            }}
          >
            <div style={{ fontSize: '11px' }}>Total (1ª Voz)</div>
            <b>{(lastLatency.totalLatencyMs / 1000).toFixed(2)} s</b>
          </div>
        </div>
      ) : (
        <div style={{ color: 'var(--mut)', fontStyle: 'italic' }}>
          Aguardando primeira fala para medir latência da rodada...
        </div>
      )}

      {validEntries.length > 1 && (
        <div style={{ color: 'var(--mut)', fontSize: '12px', borderTop: '1px solid var(--bd)', paddingTop: '6px', display: 'flex', justifyContent: 'space-between' }}>
          <span>Média ({validEntries.length} rodadas):</span>
          <span>
            STT: {avgStt}ms | TTFT: {avgTtft}ms | Frase: {avgFirstSentence}ms | TTS: {avgTts}ms | <b>Total: {(avgTotal / 1000).toFixed(2)}s</b>
          </span>
        </div>
      )}
    </div>
  );
};
