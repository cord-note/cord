import type { AgentActivity, AgentsState } from '@shared/types';

export interface ToolInfo { name: string; label: string; write: boolean }

/** The tools agents get, in the order the page lists them. */
export const TOOLS: ToolInfo[] = [
  { name: 'search',         label: 'Search notes',   write: false },
  { name: 'read_note',      label: 'Read notes',     write: false },
  { name: 'backlinks',      label: 'See backlinks',  write: false },
  { name: 'list_vaults',    label: 'List vaults',    write: false },
  { name: 'list_tags',      label: 'List tags',      write: false },
  { name: 'tag_table',      label: 'Read tag tables', write: false },
  { name: 'create_note',    label: 'Create notes',   write: true },
  { name: 'append_to_note', label: 'Add text',       write: true },
  { name: 'set_field',      label: 'Set fields',     write: true },
  { name: 'tag',            label: 'Tag',            write: true },
  { name: 'untag',          label: 'Untag',          write: true },
  { name: 'move_to_trash',  label: 'Move to trash',  write: true },
];

const VERBS: Record<string, string> = {
  search: 'searched for', read_note: 'read', backlinks: 'looked at backlinks of', list_vaults: 'listed vaults',
  list_tags: 'listed tags', tag_table: 'read a tag table', create_note: 'created', append_to_note: 'added text to',
  set_field: 'set a field on', tag: 'tagged', untag: 'untagged', move_to_trash: 'moved to trash',
};

/** "read", "created" and so on, for the activity list. */
export function verb(tool: string): string {
  return VERBS[tool] ?? tool;
}

export type ActivityFilter = 'all' | 'edits' | 'failed';

/** Filter by kind, and by client name when one is given. */
export function filterActivity(list: AgentActivity[], filter: ActivityFilter, client: string | null = null): AgentActivity[] {
  const byClient = client === null ? list : list.filter((a) => (a.client ?? null) === client);
  if (filter === 'failed') return byClient.filter((a) => !a.ok);
  if (filter === 'edits') return byClient.filter((a) => TOOLS.some((t) => t.write && t.name === a.tool));
  return byClient;
}

/** Client names seen in the log, most recent first. */
export function clientNames(list: AgentActivity[]): string[] {
  const seen: string[] = [];
  for (const a of list) if (a.client && !seen.includes(a.client)) seen.push(a.client);
  return seen;
}

export interface DayStats { calls: number; errors: number; lastError: AgentActivity | null }

/** Calls and errors since local midnight, and the newest error in the log. */
export function todayStats(list: AgentActivity[], now: number): DayStats {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = list.filter((a) => a.at >= midnight.getTime());
  return { calls: today.length, errors: today.filter((a) => !a.ok).length, lastError: list.find((a) => !a.ok) ?? null };
}

/** What the agent server is doing, for the sidebar and the Agents tab. */
export type AgentsMode = 'deviceOff' | 'off' | 'paused' | 'noToken' | 'starting' | 'running';

export function agentsMode(s: AgentsState, now: number): AgentsMode {
  if (!s.deviceEnabled) return 'deviceOff';
  if (!s.allow) return 'off';
  if (s.pausedUntil !== null && s.pausedUntil > now) return 'paused';
  if (!s.hasToken) return 'noToken';
  return s.port !== null ? 'running' : 'starting';
}

/** "14:30" today, or a short date and time. */
export function clockTime(at: number, now: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString()} ${time}`;
}

/** How often each tool was called in the log. */
export function toolCounts(list: AgentActivity[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of list) counts.set(a.tool, (counts.get(a.tool) ?? 0) + 1);
  return counts;
}

/** "just now", "5 min ago", "3 h ago", or the date. */
export function relativeTime(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString();
}

/** The config MCP clients that start a server process (Claude Desktop) need. */
export function clientConfig(exe: string, token: string): string {
  return JSON.stringify({ mcpServers: { cord: { command: exe, args: ['--mcp'], env: { CORD_MCP_TOKEN: token } } } }, null, 2);
}

/** The one-line command that adds Cord to Claude Code. */
export function claudeCodeCommand(exe: string, token: string): string {
  return `claude mcp add cord --env CORD_MCP_TOKEN=${token} -- "${exe}" --mcp`;
}
