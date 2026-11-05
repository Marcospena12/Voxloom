import React, { useEffect, useState } from 'react';
import { fetchModels } from '../services/llm';
import type { Profile, ProviderType, Settings, TtsEngine } from '../types';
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
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<string>('');
  const [isTesting, setIsTesting] = useState<boolean>(false);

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

    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, [onUpdateSettings]);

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

  return (
    <section id="settings">
      <div className="pane">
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
            <option value="browser">Navegador (grátis, offline)</option>
            <option value="api">API compatível com OpenAI (Kokoro local, OpenAI…)</option>
          </select>
        </label>

        {settings.tts === 'browser' ? (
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
        ) : (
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

        <p className="hint">
          As requisições passam pelo backend FastAPI local (proxy), eliminando problemas de CORS
          com Ollama e LM Studio. Reconhecimento de voz utiliza a Web Speech API no navegador.
          O Whisper local com GPU entrará no Marco 2.
        </p>
      </div>
    </section>
  );
};
