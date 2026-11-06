import React, { useEffect, useState } from 'react';
import { fetchModels } from '../services/llm';
import {
  clearPronunciationMemory,
  fetchPronunciationMemory,
  fetchPronunciationStatus,
} from '../services/pronunciation';
import type {
  PronunciationMemoryEntry,
  PronunciationStatus,
} from '../services/pronunciation';
import { fetchSttStatus } from '../services/stt';
import type { SttStatusResponse } from '../services/stt';
import { fetchKokoroVoices, speak, stopAudio } from '../services/tts';
import type {
  Profile,
  ProviderType,
  Settings,
  SttEngine,
  TtsEngine,
  PronunciationMode,
} from '../types';
import { categoryLabel } from '../utils/pronunciation';
import { PROVIDER_URLS } from '../utils/storage';

interface SettingsTabProps {
  settings: Settings;
  onUpdateSettings: (updater: (prev: Settings) => Settings) => void;
  profiles: Profile[];
  onSaveProfile: (profile: Profile) => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  onUpdateSettings,
  onSaveProfile,
}) => {
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [kokoroVoices, setKokoroVoices] = useState<string[]>([]);
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<string>('');
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [sttStatus, setSttStatus] = useState<SttStatusResponse | null>(null);
  const [isPlayingSample, setIsPlayingSample] = useState<boolean>(false);
  const [pronunciationStatus, setPronunciationStatus] =
    useState<PronunciationStatus | null>(null);
  const [pronunciationMemory, setPronunciationMemory] = useState<
    PronunciationMemoryEntry[]
  >([]);
  const [pronunciationBusy, setPronunciationBusy] = useState<boolean>(false);

  useEffect(() => {
    const updateVoices = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const voices = window.speechSynthesis
          .getVoices()
          .filter((v) => v.lang.startsWith('en'));
        setBrowserVoices(voices);

        if (voices.length > 0) {
          onUpdateSettings((prev) => {
            if (!prev.voice) {
              return { ...prev, voice: voices[0].name };
            }
            return prev;
          });
        }
      }
    };

    updateVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }

    // Check backend STT status
    fetchSttStatus()
      .then((status) => setSttStatus(status))
      .catch((e) => console.warn('Não foi possível obter status do STT:', e));

    // Fetch Kokoro voices from backend
    fetchKokoroVoices()
      .then((voices) => setKokoroVoices(voices))
      .catch((e) => console.warn('Não foi possível carregar vozes Kokoro:', e));

    fetchPronunciationStatus()
      .then((status) => setPronunciationStatus(status))
      .catch((e) => console.warn('Não foi possível obter status de pronúncia:', e));

    fetchPronunciationMemory()
      .then((memory) => setPronunciationMemory(memory.entries))
      .catch((e) => console.warn('Não foi possível carregar memória de pronúncia:', e));

    return () => {
      stopAudio();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, [onUpdateSettings]);

  const handleTestVoice = async () => {
    if (isPlayingSample) {
      stopAudio();
      setIsPlayingSample(false);
      return;
    }

    setIsPlayingSample(true);
    try {
      const sampleText =
        'Hello! I am your English teacher. How does this voice sound to you?';
      await speak(sampleText, settings);
    } catch (e) {
      console.error('Falha ao reproduzir exemplo de voz:', e);
    } finally {
      setIsPlayingSample(false);
    }
  };

  const handleProviderChange = (newProvider: ProviderType) => {
    const defaultUrl = PROVIDER_URLS[newProvider] || settings.url;
    onUpdateSettings((prev) => ({
      ...prev,
      provider: newProvider,
      url: defaultUrl,
    }));
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setConnectionStatus('Testando conexão…');
    try {
      const models = await fetchModels(settings);
      setModelOptions(models);
      setConnectionStatus(`Conectado com sucesso! ${models.length} modelo(s) encontrado(s).`);
    } catch (err: any) {
      setConnectionStatus(`Falha: ${err.message || 'Erro desconhecido'}`);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveCurrentAsProfile = () => {
    const name = window.prompt('Nome do novo perfil:', `${settings.provider} · ${settings.model || 'novo'}`);
    if (!name || !name.trim()) return;

    onSaveProfile({
      name: name.trim(),
      provider: settings.provider,
      url: settings.url,
      model: settings.model,
      key: settings.key,
    });
    alert(`Perfil "${name.trim()}" salvo com sucesso!`);
  };

  const handleClearPronunciationMemory = async () => {
    if (!window.confirm('Limpar todo o histórico de erros de pronúncia?')) return;
    setPronunciationBusy(true);
    try {
      const memory = await clearPronunciationMemory();
      setPronunciationMemory(memory.entries);
      setPronunciationStatus((prev) =>
        prev ? { ...prev, memoryCount: memory.total } : prev
      );
    } catch (err) {
      console.error('Falha ao limpar memória de pronúncia:', err);
    } finally {
      setPronunciationBusy(false);
    }
  };

  return (
    <section id="settings">
      <div className="pane">
        <h2>Reconhecimento de Voz (STT)</h2>
        <label>
          Motor de STT
          <select
            value={settings.stt}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                stt: e.target.value as SttEngine,
              }))
            }
          >
            <option value="local">Local (Silero VAD + faster-whisper na GPU) [Recomendado]</option>
            <option value="browser">Navegador (Web Speech API com debounce adaptativo)</option>
          </select>
        </label>

        {settings.stt === 'local' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="two">
              <label>
                Modelo Whisper (Backend)
                <select
                  value={settings.sttModel}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, sttModel: e.target.value }))
                  }
                >
                  <option value="large-v3-turbo">large-v3-turbo (GPU float16 ~1.5 GB)</option>
                  <option value="medium">medium (GPU float16 ~2.5 GB)</option>
                  <option value="small">small (Fallback CPU int8 / leve)</option>
                </select>
              </label>

              <label>
                Idioma do Aluno
                <select
                  value={settings.sttAutoDetect ? 'auto' : 'en'}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      sttAutoDetect: e.target.value === 'auto',
                    }))
                  }
                >
                  <option value="en">English (fixo - anti-alucinação)</option>
                  <option value="auto">Auto-detectar idioma</option>
                </select>
              </label>
            </div>

            <div className="two">
              <label>
                Silêncio base para envio (ms)
                <input
                  type="number"
                  min={400}
                  max={2500}
                  step={100}
                  value={settings.vadBaseSilenceMs}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      vadBaseSilenceMs: parseInt(e.target.value, 10) || 800,
                    }))
                  }
                />
              </label>

              <label>
                Silêncio estendido se incompleto (ms)
                <input
                  type="number"
                  min={800}
                  max={4000}
                  step={100}
                  value={settings.vadExtendedSilenceMs}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      vadExtendedSilenceMs: parseInt(e.target.value, 10) || 1500,
                    }))
                  }
                />
              </label>
            </div>

            {sttStatus && (
              <p className="hint">
                Backend STT: {sttStatus.cuda_available ? '🟢 GPU CUDA disponível' : '🟡 CPU Ativa'} | Dispositivo: {sttStatus.active_device} | Modelo: {sttStatus.active_model}
              </p>
            )}
          </div>
        ) : (
          <div className="two">
            <label>
              Debounce de pausa base (ms)
              <input
                type="number"
                min={400}
                max={2000}
                step={100}
                value={settings.vadBaseSilenceMs}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    vadBaseSilenceMs: parseInt(e.target.value, 10) || 800,
                  }))
                }
              />
            </label>
            <label>
              Debounce de fala incompleta (ms)
              <input
                type="number"
                min={800}
                max={3000}
                step={100}
                value={settings.vadExtendedSilenceMs}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    vadExtendedSilenceMs: parseInt(e.target.value, 10) || 1500,
                  }))
                }
              />
            </label>
          </div>
        )}

        <h2>Pronúncia</h2>
        <label
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={settings.pronunciation}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                pronunciation: e.target.checked,
              }))
            }
          />
          <span>Feedback de pronúncia na conversa e na prática</span>
        </label>

        <label>
          Modo de análise
          <select
            value={settings.pronunciationMode}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                pronunciationMode: e.target.value as PronunciationMode,
              }))
            }
          >
            <option value="phoneme">Fonemas (preciso, ~0,5s por frase)</option>
            <option value="whisper">Whisper (leve, usa confiança das palavras)</option>
          </select>
        </label>

        {pronunciationStatus ? (
          <p className="hint">
            {pronunciationStatus.available
              ? `Modelo ${pronunciationStatus.model} · CPU · ${pronunciationStatus.vramMb} MB VRAM · ${pronunciationStatus.memoryCount} padrão(ões) na memória`
              : pronunciationStatus.error || 'Modelo indisponível. Rode o preparo no run.ps1.'}
          </p>
        ) : (
          <p className="hint">Verificando modelo de pronúncia…</p>
        )}

        <div className="pronunciation-memory">
          <div className="row" style={{ alignItems: 'center' }}>
            <span className="hint" style={{ flex: 1 }}>
              Memória de erros ({pronunciationMemory.length})
            </span>
            <button
              type="button"
              className="btn"
              disabled={pronunciationBusy || pronunciationMemory.length === 0}
              onClick={handleClearPronunciationMemory}
            >
              {pronunciationBusy ? 'Limpando…' : 'Limpar memória'}
            </button>
          </div>
          {pronunciationMemory.length === 0 ? (
            <p className="hint">
              Ainda não há padrões registrados. Os erros aparecem aqui após as avaliações.
            </p>
          ) : (
            pronunciationMemory.slice(0, 6).map((entry) => (
              <div className="note" key={`${entry.word}-${entry.category}`}>
                <span>
                  <strong>{entry.word}</strong> · {categoryLabel(entry.category)}
                </span>
                <span className="hint">
                  {entry.count}x · {Math.round(entry.avg_score)}%
                </span>
              </div>
            ))
          )}
        </div>

        <h2>Modelo de texto (cérebro)</h2>
        <div className="two">
          <label>
            Provedor
            <select
              value={settings.provider}
              onChange={(e) => handleProviderChange(e.target.value as ProviderType)}
            >
              <option value="ollama">Ollama (local)</option>
              <option value="lmstudio">LM Studio (local)</option>
              <option value="openai">OpenAI</option>
              <option value="custom">Outro (compatível com OpenAI)</option>
            </select>
          </label>

          <label>
            Modelo
            <input
              list="models-list"
              value={settings.model}
              placeholder="qwen3:8b ou gemma3:12b"
              onChange={(e) =>
                onUpdateSettings((prev) => ({ ...prev, model: e.target.value }))
              }
            />
            <datalist id="models-list">
              {modelOptions.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>

        <label>
          URL base
          <input
            value={settings.url}
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, url: e.target.value }))
            }
          />
        </label>

        <label>
          API key (se necessário)
          <input
            type="password"
            autoComplete="off"
            value={settings.key}
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, key: e.target.value }))
            }
          />
        </label>

        <div className="row">
          <button
            className="btn"
            type="button"
            disabled={isTesting}
            onClick={handleTestConnection}
          >
            {isTesting ? 'Testando…' : 'Testar conexão e listar modelos'}
          </button>
          <span className="hint" style={{ alignSelf: 'center' }}>
            {connectionStatus}
          </span>
        </div>

        <div className="two">
          <label>
            Desativar raciocínio (mais rápido)
            <select
              value={settings.nothink}
              onChange={(e) =>
                onUpdateSettings((prev) => ({ ...prev, nothink: e.target.value }))
              }
            >
              <option value="1">Sim (/no_think)</option>
              <option value="0">Não</option>
            </select>
          </label>

          <label>
            Perfis
            <button
              className="btn"
              type="button"
              onClick={handleSaveCurrentAsProfile}
            >
              Salvar config. atual como perfil
            </button>
          </label>
        </div>

        <h2>Voz da professora</h2>
        <label>
          Motor de voz
          <select
            value={settings.tts}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                tts: e.target.value as TtsEngine,
              }))
            }
          >
            <option value="kokoro">Kokoro TTS Local (Natural, alta qualidade) [Padrão]</option>
            <option value="browser">Navegador (grátis, offline)</option>
            <option value="api">API compatível com OpenAI (Kokoro-FastAPI, OpenAI…)</option>
          </select>
        </label>

        {settings.tts === 'kokoro' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="two">
              <label>
                Voz Kokoro
                <select
                  value={settings.kokoroVoice}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, kokoroVoice: e.target.value }))
                  }
                >
                  {kokoroVoices.length > 0 ? (
                    kokoroVoices.map((v) => (
                      <option key={v} value={v}>
                        {v} {v === 'af_heart' ? '(Recomendada)' : ''}
                      </option>
                    ))
                  ) : (
                    <option value="af_heart">af_heart (Recomendada)</option>
                  )}
                </select>
              </label>

              <label>
                Velocidade da fala ({settings.kokoroSpeed}x)
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={settings.kokoroSpeed}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      kokoroSpeed: parseFloat(e.target.value),
                    }))
                  }
                />
              </label>
            </div>

            <div className="row">
              <button
                className="btn"
                type="button"
                onClick={handleTestVoice}
              >
                {isPlayingSample ? '⏹ Parar exemplo' : '🔊 Ouvir exemplo da voz'}
              </button>
            </div>

            <p className="hint">
              Kokoro ONNX roda 100% local com ~500ms de latência por frase, cache de memória para frases frequentes e fallback automático para o navegador se houver atraso.
            </p>
          </div>
        )}

        {settings.tts === 'browser' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label>
              Voz do navegador
              <select
                value={settings.voice}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, voice: e.target.value }))
                }
              >
                {browserVoices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </label>

            <div className="row">
              <button
                className="btn"
                type="button"
                onClick={handleTestVoice}
              >
                {isPlayingSample ? '⏹ Parar exemplo' : '🔊 Ouvir exemplo da voz'}
              </button>
            </div>
          </div>
        )}

        {settings.tts === 'api' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label>
              URL base (TTS API)
              <input
                value={settings.ttsUrl}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, ttsUrl: e.target.value }))
                }
              />
            </label>
            <div className="two">
              <label>
                Modelo
                <input
                  value={settings.ttsModel}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      ttsModel: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Voz
                <input
                  value={settings.ttsVoice}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      ttsVoice: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <label>
              API key (se necessário)
              <input
                type="password"
                autoComplete="off"
                value={settings.ttsKey}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, ttsKey: e.target.value }))
                }
              />
            </label>

            <div className="row">
              <button
                className="btn"
                type="button"
                onClick={handleTestVoice}
              >
                {isPlayingSample ? '⏹ Parar exemplo' : '🔊 Ouvir exemplo da voz'}
              </button>
            </div>
          </div>
        )}

        <h2>Professora</h2>
        <div className="two">
          <label>
            Nome
            <input
              value={settings.name}
              onChange={(e) =>
                onUpdateSettings((prev) => ({ ...prev, name: e.target.value }))
              }
            />
          </label>
          <label>
            Nível CEFR
            <select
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
          </label>
        </div>
        <div className="two">
          <label>
            Idioma do microfone
            <select
              value={settings.lang}
              onChange={(e) =>
                onUpdateSettings((prev) => ({ ...prev, lang: e.target.value }))
              }
            >
              <option value="en-US">English (US)</option>
              <option value="en-GB">English (UK)</option>
            </select>
          </label>
        </div>

        <h2>Campanha</h2>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={settings.campaignHintFirst}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                campaignHintFirst: e.target.checked,
              }))
            }
          />
          Na primeira tentativa errada, mostrar apenas a dica (sem revelar a
          correção)
        </label>

        <h2>Depuração e Diagnóstico</h2>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={Boolean(settings.debugLatency)}
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, debugLatency: e.target.checked }))
            }
          />
          <span>Exibir painel de medição de latência ponta a ponta (STT ➔ TTFT ➔ Frase ➔ TTS ➔ Áudio)</span>
        </label>

        <p className="hint">
          As requisições passam pelo backend FastAPI local (proxy).
          Com o motor local ativo, o áudio é capturado via Silero VAD no navegador e transcrito pelo faster-whisper na sua RTX 5060 Ti com baixa latência e word timestamps.
        </p>
      </div>
    </section>
  );
};
