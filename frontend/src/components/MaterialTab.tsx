import React from 'react';
import type { Note, Settings } from '../types';

interface MaterialTabProps {
  settings: Settings;
  onUpdateSettings: (updater: (prev: Settings) => Settings) => void;
  notes: Note[];
  onUpdateNotes: (updater: (prev: Note[]) => Note[]) => void;
}

export const MaterialTab: React.FC<MaterialTabProps> = ({
  settings,
  onUpdateSettings,
  notes,
  onUpdateNotes,
}) => {
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newNotes: Note[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const text = await f.text();
      newNotes.push({ name: f.name, text });
    }

    onUpdateNotes((prev) => [...prev, ...newNotes]);
    e.target.value = '';
  };

  const handleRemoveNote = (index: number) => {
    onUpdateNotes((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <section id="material">
      <div className="pane">
        <p className="hint">
          Arquivos .txt ou .md (gramática, vocabulário, listas de erros comuns, roteiros de aula).
          O conteúdo é enviado ao modelo como base da professora. Limite: ~6.000 caracteres no total.
        </p>

        <label>
          Instruções para a professora
          <textarea
            id="style"
            rows={4}
            value={settings.style}
            placeholder="Ex.: Corrija só erros que atrapalham a comunicação. Foque em phrasal verbs."
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, style: e.target.value }))
            }
          />
        </label>

        <label>
          Adicionar arquivos (.txt, .md)
          <input
            type="file"
            id="file"
            accept=".txt,.md"
            multiple
            onChange={handleFileUpload}
          />
        </label>

        <div id="notes" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {notes.map((n, i) => (
            <div key={i} className="note">
              <span>
                {n.name} · {n.text.length} caracteres
              </span>
              <button
                className="btn"
                type="button"
                onClick={() => handleRemoveNote(i)}
              >
                Remover
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
