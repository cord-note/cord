import { create } from 'zustand';
import { listen } from '@tauri-apps/api/event';
import type { AgentActivity, AgentClient, AgentsState, UpdateAgentsInput } from '@shared/types';
import { api } from '../ipc';
import { log } from '../lib/log';

interface AgentsStore {
  state: AgentsState | null;
  activity: AgentActivity[];
  clients: AgentClient[];
  /** When the last agent call arrived, so the sidebar can flash. */
  lastCallAt: number;
  load: () => Promise<void>;
  update: (patch: Partial<UpdateAgentsInput>) => Promise<void>;
  setDevice: (enabled: boolean) => Promise<void>;
  /** Pause for some minutes; null resumes. */
  pause: (minutes: number | null) => Promise<void>;
  block: (name: string, blocked: boolean) => Promise<void>;
  /** Follows the server's status, clients and agent calls; returns the stop function. */
  follow: () => () => void;
}

export const useAgentsStore = create<AgentsStore>((set, get) => {
  /** Run a command that returns the new state, logging failures. */
  const apply = async (what: string, call: () => Promise<AgentsState>): Promise<void> => {
    try {
      set({ state: await call() });
    } catch (e) {
      log('error', 'agents', `${what} failed`, { error: String(e) });
    }
  };

  return {
    state: null,
    activity: [],
    clients: [],
    lastCallAt: 0,

    load: async () => {
      try {
        const [state, activity, clients] = await Promise.all([api.agents.get(), api.agents.activity(), api.agents.clients()]);
        set({ state, activity, clients });
      } catch (e) {
        log('warn', 'agents', 'Loading agent settings failed', { error: String(e) });
      }
    },

    update: async (patch) => {
      const cur = get().state;
      if (!cur) return;
      const next = { allow: cur.allow, edit: cur.edit, vaults: cur.vaults, disabledTools: cur.disabledTools, ...patch };
      set({ state: { ...cur, ...next } }); // Show the change at once.
      try {
        set({ state: await api.agents.update(next) });
      } catch (e) {
        log('error', 'agents', 'Saving agent settings failed', { error: String(e) });
        set({ state: cur });
      }
    },

    setDevice: async (enabled) => {
      const cur = get().state;
      if (cur) set({ state: { ...cur, deviceEnabled: enabled } });
      await apply('Switching agents for this device', () => api.agents.setDevice(enabled));
    },

    pause: (minutes) => apply('Pausing agents', () => api.agents.pause(minutes)),

    block: (name, blocked) => apply('Blocking a client', () => api.agents.block(name, blocked)),

    follow: () => {
      const stops: (() => void)[] = [];
      let stopped = false;
      const keep = (p: Promise<() => void>): void => {
        void p.then((un) => { if (stopped) un(); else stops.push(un); });
      };
      keep(listen<{ port: number | null; since: number | null }>('agents-status', (e) => {
        const cur = get().state;
        if (cur) set({ state: { ...cur, port: e.payload.port, since: e.payload.since } });
        // A pause may have ended on its own; reload to clear it.
        if (cur?.pausedUntil && cur.pausedUntil <= Date.now()) void get().load();
      }));
      keep(listen<AgentClient[]>('agents-clients', (e) => set({ clients: e.payload })));
      // The event has no note title, so reload the list (it resolves titles).
      keep(listen('agent-activity', () => {
        set({ lastCallAt: Date.now() });
        void Promise.all([api.agents.activity(), api.agents.clients()])
          .then(([activity, clients]) => set({ activity, clients }))
          .catch(() => undefined);
      }));
      void get().load();
      return () => { stopped = true; stops.forEach((un) => un()); };
    },
  };
});

