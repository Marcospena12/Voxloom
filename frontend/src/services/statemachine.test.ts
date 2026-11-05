import { describe, expect, it } from 'vitest';
import type { OrbState } from '../types';

describe('Voice Conversation State Machine Transitions', () => {
  type Action =
    | { type: 'CLICK_START' }
    | { type: 'VAD_SPEECH_START' }
    | { type: 'VAD_SPEECH_END' }
    | { type: 'FIRST_AUDIO_START' }
    | { type: 'BARGE_IN_TRIGGERED' }
    | { type: 'AUDIO_PLAYBACK_FINISHED' }
    | { type: 'USER_PAUSE' };

  function transition(state: OrbState, action: Action): OrbState {
    switch (state) {
      case 'idle':
        if (action.type === 'CLICK_START') return 'listening';
        return state;

      case 'listening':
        if (action.type === 'USER_PAUSE') return 'idle';
        if (action.type === 'VAD_SPEECH_END') return 'thinking';
        return state;

      case 'thinking':
        if (action.type === 'USER_PAUSE') return 'idle';
        if (action.type === 'FIRST_AUDIO_START') return 'speaking';
        return state;

      case 'speaking':
        if (action.type === 'USER_PAUSE') return 'idle';
        if (action.type === 'BARGE_IN_TRIGGERED') return 'interrupted';
        if (action.type === 'AUDIO_PLAYBACK_FINISHED') return 'listening';
        return state;

      case 'interrupted':
        if (action.type === 'VAD_SPEECH_START' || action.type === 'AUDIO_PLAYBACK_FINISHED')
          return 'listening';
        if (action.type === 'USER_PAUSE') return 'idle';
        return state;

      default:
        return state;
    }
  }

  it('progresses smoothly through the hands-free conversational loop', () => {
    let state: OrbState = 'idle';

    // 1. User starts conversation
    state = transition(state, { type: 'CLICK_START' });
    expect(state).toBe('listening');

    // 2. Student finishes speaking
    state = transition(state, { type: 'VAD_SPEECH_END' });
    expect(state).toBe('thinking');

    // 3. Teacher begins speaking first sentence
    state = transition(state, { type: 'FIRST_AUDIO_START' });
    expect(state).toBe('speaking');

    // 4. Teacher finishes speaking -> hands-free automatically returns to listening
    state = transition(state, { type: 'AUDIO_PLAYBACK_FINISHED' });
    expect(state).toBe('listening');
  });

  it('transitions to interrupted on barge-in while speaking', () => {
    let state: OrbState = 'speaking';

    // Student interrupts teacher
    state = transition(state, { type: 'BARGE_IN_TRIGGERED' });
    expect(state).toBe('interrupted');

    // Automatically transitions to listening student's new speech
    state = transition(state, { type: 'VAD_SPEECH_START' });
    expect(state).toBe('listening');
  });

  it('pauses immediately to idle from any active state when user pauses', () => {
    expect(transition('speaking', { type: 'USER_PAUSE' })).toBe('idle');
    expect(transition('listening', { type: 'USER_PAUSE' })).toBe('idle');
    expect(transition('thinking', { type: 'USER_PAUSE' })).toBe('idle');
    expect(transition('interrupted', { type: 'USER_PAUSE' })).toBe('idle');
  });
});
