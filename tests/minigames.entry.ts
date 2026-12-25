// Test page: opens one minigame with a fake match behind it.
import { openMinigame, MINIGAME_IDS } from '../client/minigames';
import type { SabotageState } from '../shared/types';

const state = { done: false, sab: null as SabotageState | null };
(window as unknown as { test: unknown }).test = {
  ids: MINIGAME_IDS,
  state,
  open(kind: string) {
    state.done = false;
    state.sab = kind === 'lights' ? { kind: 'lights', timeLeft: 0, lights: [false, true, false, false, true] }
      : kind === 'oxygen' ? { kind: 'oxygen', timeLeft: 30, code: '48213', codes: [false, false] }
      : kind === 'comms' ? { kind: 'comms', timeLeft: 0, comms: 23 }
      : kind === 'reactor' ? { kind: 'reactor', timeLeft: 30, pads: {} } : null;
    document.getElementById('root')!.innerHTML = '';
    openMinigame(document.getElementById('root')!, kind, kind, {
      myId: 1,
      sabotage: () => state.sab,
      finish: () => { state.done = true; },
      fix: (value) => {
        const s = state.sab!;
        if (s.kind === 'lights') { s.lights![value!] = !s.lights![value!]; state.done = s.lights!.every(Boolean); }
        if (s.kind === 'oxygen') state.done = String(value) === s.code;
        if (s.kind === 'comms') state.done = Math.abs(value! - s.comms!) <= 4;
        if (s.kind === 'reactor') { if (value) { s.pads![1] = 0; state.done = true; } else delete s.pads![1]; }
      },
    }, () => {});
  },
};
