import { useEffect, useState } from 'react';
import { CampaignTab } from './components/CampaignTab';
import { MaterialTab } from './components/MaterialTab';
import { PracticeTab } from './components/PracticeTab';
import { PronunciationPractice } from './components/PronunciationPractice';
import { SettingsTab } from './components/SettingsTab';
import type { Note, Profile, Settings, TabType } from './types';
import {
  loadNotes,
  loadProfiles,
  loadSettings,
  saveNotes,
  saveProfiles,
  saveSettings,
} from './utils/storage';

export function App() {
  const [activeTab, setActiveTab] = useState<TabType>('practice');
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [profiles, setProfiles] = useState<Profile[]>(loadProfiles);
  const [notes, setNotes] = useState<Note[]>(loadNotes);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveProfiles(profiles);
  }, [profiles]);

  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  const handleSaveProfile = (newProfile: Profile) => {
    setProfiles((prev) => [...prev, newProfile]);
  };

  return (
    <div className="app-container">
      <header>
        <h1>Speakly</h1>
        <nav>
          <button
            type="button"
            className={activeTab === 'practice' ? 'on' : ''}
            onClick={() => setActiveTab('practice')}
          >
            Praticar
          </button>
          <button
            type="button"
            className={activeTab === 'campaign' ? 'on' : ''}
            onClick={() => setActiveTab('campaign')}
          >
            Campanha
          </button>
          <button
            type="button"
            className={activeTab === 'pronunciation' ? 'on' : ''}
            onClick={() => setActiveTab('pronunciation')}
          >
            Pronúncia
          </button>
          <button
            type="button"
            className={activeTab === 'material' ? 'on' : ''}
            onClick={() => setActiveTab('material')}
          >
            Material
          </button>
          <button
            type="button"
            className={activeTab === 'settings' ? 'on' : ''}
            onClick={() => setActiveTab('settings')}
          >
            Configurações
          </button>
        </nav>
      </header>

      <main>
        {activeTab === 'practice' && (
          <PracticeTab
            settings={settings}
            onUpdateSettings={setSettings}
            notes={notes}
          />
        )}

        {activeTab === 'campaign' && <CampaignTab settings={settings} />}

        {activeTab === 'pronunciation' && (
          <PronunciationPractice settings={settings} />
        )}

        {activeTab === 'material' && (
          <MaterialTab
            settings={settings}
            onUpdateSettings={setSettings}
            notes={notes}
            onUpdateNotes={setNotes}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            settings={settings}
            onUpdateSettings={setSettings}
            profiles={profiles}
            onSaveProfile={handleSaveProfile}
          />
        )}
      </main>
    </div>
  );
}

export default App;
