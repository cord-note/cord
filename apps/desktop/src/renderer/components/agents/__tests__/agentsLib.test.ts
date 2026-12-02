import { describe, it, expect } from 'bun:test';
import type { AgentActivity, AgentsState } from '@shared/types';
import { agentsMode, claudeCodeCommand, clientConfig, clientNames, filterActivity, relativeTime, todayStats, toolCounts } from '../agentsLib';

const call = (tool: string, ok = true): AgentActivity => ({ at: 0, tool, target: null, ok, error: ok ? null : 'no', note: null });

describe('clientConfig', () => {
  it('starts this Cord with --mcp and the token', () => {
    const c = JSON.parse(clientConfig('C:\\Program Files\\Cord\\cord.exe', 'abc')) as {
      mcpServers: { cord: { command: string; args: string[]; env: Record<string, string> } };
    };
    expect(c.mcpServers.cord).toEqual({ command: 'C:\\Program Files\\Cord\\cord.exe', args: ['--mcp'], env: { CORD_MCP_TOKEN: 'abc' } });
  });

  it('quotes the path in the Claude Code command', () => {
    expect(claudeCodeCommand('C:\\A B\\cord.exe', 't')).toBe('claude mcp add cord --env CORD_MCP_TOKEN=t -- "C:\\A B\\cord.exe" --mcp');
  });
});

describe('activity helpers', () => {
  const list = [call('search'), call('create_note'), call('tag', false), call('search')];

  it('filters edits and failures', () => {
    expect(filterActivity(list, 'all')).toHaveLength(4);
    expect(filterActivity(list, 'edits').map((a) => a.tool)).toEqual(['create_note', 'tag']);
    expect(filterActivity(list, 'failed').map((a) => a.tool)).toEqual(['tag']);
  });

  it('counts calls per tool', () => {
    expect(toolCounts(list).get('search')).toBe(2);
    expect(toolCounts(list).get('read_note')).toBeUndefined();
  });

  it('says how long ago', () => {
    expect(relativeTime(0, 10_000)).toBe('just now');
    expect(relativeTime(0, 5 * 60_000)).toBe('5 min ago');
    expect(relativeTime(0, 3 * 3_600_000)).toBe('3 h ago');
  });
});

describe('clients, stats and mode', () => {
  const at = (tool: string, client: string | null, when: number, ok = true): AgentActivity => ({ ...call(tool, ok), client, at: when });
  const now = new Date(2026, 11, 1, 15, 0).getTime();
  const yesterday = new Date(2026, 10, 30, 23, 0).getTime();
  const list = [at('search', 'claude-code', now - 1000), at('tag', 'claude-desktop', now - 2000, false), at('search', null, yesterday, false)];

  it('filters by client and lists client names', () => {
    expect(filterActivity(list, 'all', 'claude-code')).toHaveLength(1);
    expect(filterActivity(list, 'failed', 'claude-desktop').map((a) => a.tool)).toEqual(['tag']);
    expect(clientNames(list)).toEqual(['claude-code', 'claude-desktop']);
  });

  it('counts today from local midnight', () => {
    const s = todayStats(list, now);
    expect([s.calls, s.errors, s.lastError?.tool]).toEqual([2, 1, 'tag']);
  });

  it('names the server mode', () => {
    const base: AgentsState = {
      allow: true, edit: false, vaults: [], hasToken: true, port: 4100, since: 1, exe: '', deviceEnabled: true,
      pausedUntil: null, disabledTools: [], blockedClients: [],
    };
    expect(agentsMode(base, now)).toBe('running');
    expect(agentsMode({ ...base, deviceEnabled: false }, now)).toBe('deviceOff');
    expect(agentsMode({ ...base, allow: false }, now)).toBe('off');
    expect(agentsMode({ ...base, pausedUntil: now + 1 }, now)).toBe('paused');
    expect(agentsMode({ ...base, pausedUntil: now - 1, port: null }, now)).toBe('starting');
    expect(agentsMode({ ...base, hasToken: false }, now)).toBe('noToken');
  });
});
