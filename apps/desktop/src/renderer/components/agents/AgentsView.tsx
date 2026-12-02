import { useEffect, useState } from 'react';
import { Ban, Check, Copy, KeyRound, Lock, Pause, Pencil, Play, Eye } from 'lucide-react';
import type { AgentActivity, AgentClient } from '@shared/types';
import { api } from '../../ipc';
import { useAgentsStore } from '../../store/agents';
import { useVaultStore } from '../../store/vaults';
import { log } from '../../lib/log';
import {
  TOOLS, agentsMode, claudeCodeCommand, clientConfig, clientNames, clockTime, filterActivity, relativeTime, todayStats,
  toolCounts, verb, type ActivityFilter, type AgentsMode,
} from './agentsLib';
import styles from './AgentsView.module.css';

type Client = 'desktop' | 'code';

interface Props {
  onOpenNote: (vaultId: string, noteId: string) => void;
}

function Switch({ on, disabled, label, onChange }: { on: boolean; disabled?: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`${styles.switch} ${on ? styles.switchOn : ''}`}
      onClick={() => onChange(!on)}
    >
      <span className={styles.thumb} />
    </button>
  );
}

const PILL: Record<AgentsMode, string> = {
  deviceOff: 'Off on this device',
  off: 'Off',
  paused: 'Paused',
  noToken: 'Needs a token',
  starting: 'Starting…',
  running: 'Running',
};

export default function AgentsView({ onOpenNote }: Props) {
  const vaults = useVaultStore((s) => s.vaults);
  const { state, activity, clients, update, setDevice, pause, block } = useAgentsStore();
  const [token, setToken] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [client, setClient] = useState<Client>('desktop');
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [byClient, setByClient] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Keep "5 min ago" honest.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { setNow(Date.now()); }, [activity, clients, state]);

  if (!state) return <div className={styles.panel} />;

  const mode = agentsMode(state, now);
  const off = mode === 'deviceOff' || mode === 'off' || mode === 'paused';
  const stats = todayStats(activity, now);

  const toggleVault = (id: string): void => {
    void update({ vaults: state.vaults.includes(id) ? state.vaults.filter((v) => v !== id) : [...state.vaults, id] });
  };
  const toggleTool = (name: string): void => {
    const d = state.disabledTools;
    void update({ disabledTools: d.includes(name) ? d.filter((t) => t !== name) : [...d, name] });
  };

  const newToken = async (): Promise<void> => {
    try {
      const r = await api.agents.newToken();
      setToken(r.token);
      setConfirmReplace(false);
      setCopied(false);
      await useAgentsStore.getState().load();
    } catch (e) {
      log('error', 'agents', 'Making a token failed', { error: String(e) });
    }
  };

  const snippet = token ? (client === 'desktop' ? clientConfig(state.exe, token) : claudeCodeCommand(state.exe, token)) : '';
  const copy = (): void => {
    void navigator.clipboard.writeText(snippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const counts = toolCounts(activity);
  const names = clientNames(activity);
  const shown = filterActivity(activity, filter, byClient).slice(0, 60);

  return (
    <div className={styles.panel}>
      <header className={styles.header}>
        <span className={styles.title}>Agents</span>
        <span className={`${styles.status} ${mode === 'running' ? styles.statusOn : off ? styles.statusOff : styles.statusWait}`}>
          <span className={styles.statusDot} />
          {PILL[mode]}
        </span>
      </header>

      <div className={styles.body}>
        <div className={styles.mainCol}>
        <p className={styles.lead}>
          Let AI agents (Claude Desktop, Claude Code and other MCP clients) work with your notes while Cord is
          open and unlocked. They only see the vaults you pick.
        </p>

        <section className={`${styles.card} ${styles.statusCard} ${off ? styles.statusCardOff : ''}`} aria-live="polite">
          <div className={styles.statusMain}>
            <div>
              <div className={styles.statusTitle}>{statusTitle(mode, state.pausedUntil, state.since, now)}</div>
              <div className={styles.rowHint}>{statusHint(mode, state.port)}</div>
            </div>
            {mode === 'paused' ? (
              <button type="button" className={styles.btn} onClick={() => void pause(null)}><Play size={13} />Resume</button>
            ) : mode === 'running' || mode === 'starting' || mode === 'noToken' ? (
              <button type="button" className={styles.btn} onClick={() => void pause(60)}><Pause size={13} />Pause 1 hour</button>
            ) : null}
          </div>
          <div className={styles.stats}>
            <Stat label="Calls today" value={stats.calls} />
            <Stat label="Errors today" value={stats.errors} warn={stats.errors > 0} />
            <Stat label="Clients now" value={clients.length} />
          </div>
          {stats.lastError && (
            <p className={styles.lastError}>
              Last error, {relativeTime(stats.lastError.at, now)}{stats.lastError.client ? ` from ${stats.lastError.client}` : ''} ({stats.lastError.tool}): <span className={styles.error}>{stats.lastError.error}</span>
            </p>
          )}
          <div className={`${styles.switchRow} ${styles.deviceRow}`}>
            <div>
              <div className={styles.rowTitle}>Agents on this device</div>
              <div className={styles.rowHint}>Off means no server and nothing running in the background, for every user. Your settings and history stay.</div>
            </div>
            <Switch on={state.deviceEnabled} label="Agents on this device" onChange={(v) => void setDevice(v)} />
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.switchRow}>
            <div>
              <div className={styles.rowTitle}>Allow agents</div>
              <div className={styles.rowHint}>Starts a server on this computer only. Locking Cord stops it.</div>
            </div>
            <Switch on={state.allow} label="Allow agents" onChange={(v) => void update({ allow: v })} />
          </div>
          <div className={styles.switchRow}>
            <div>
              <div className={styles.rowTitle}>Agents can edit</div>
              <div className={styles.rowHint}>Create notes, add text, set fields, tag, move to trash. Never empties the trash.</div>
            </div>
            <Switch on={state.edit} label="Agents can edit" onChange={(v) => void update({ edit: v })} />
          </div>
        </section>

        <section className={`${styles.section} ${off ? styles.dim : ''}`}>
          <div className={styles.sectionHead}>
            <h3 className={styles.heading}>Vaults agents can see</h3>
            <span className={styles.headActions}>
              <button type="button" className={styles.link} onClick={() => void update({ vaults: vaults.map((v) => v.id) })}>All</button>
              <button type="button" className={styles.link} onClick={() => void update({ vaults: [] })}>None</button>
            </span>
          </div>
          <div className={styles.chips}>
            {vaults.map((v) => {
              const on = state.vaults.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={on}
                  className={`${styles.chip} ${on ? styles.chipOn : ''}`}
                  onClick={() => toggleVault(v.id)}
                >
                  <span className={styles.vaultDot} style={{ background: v.color ?? 'var(--text-muted)' }} />
                  {v.name}
                  {on && <Check size={12} strokeWidth={2.25} />}
                </button>
              );
            })}
          </div>
          {state.allow && state.vaults.length === 0 && (
            <p className={styles.warn}>No vaults picked, so agents see nothing yet.</p>
          )}
        </section>

        <section className={`${styles.section} ${off ? styles.dim : ''}`}>
          <div className={styles.sectionHead}>
            <h3 className={styles.heading}>What agents can do</h3>
            <span className={styles.rowHint}>Click a tool to switch it off or on.</span>
          </div>
          <div className={styles.tools}>
            {TOOLS.map((t) => {
              const locked = t.write && !state.edit;
              const disabled = state.disabledTools.includes(t.name);
              const n = counts.get(t.name) ?? 0;
              return (
                <button
                  key={t.name}
                  type="button"
                  aria-pressed={!disabled && !locked}
                  className={`${styles.tool} ${locked || disabled ? styles.toolOff : ''}`}
                  title={locked ? 'Turn on "Agents can edit" first' : disabled ? `${t.name}: off` : `${t.name}: on`}
                  disabled={locked}
                  onClick={() => toggleTool(t.name)}
                >
                  {locked ? <Lock size={12} /> : disabled ? <Ban size={12} /> : t.write ? <Pencil size={12} /> : <Eye size={12} />}
                  <span className={styles.toolLabel}>{t.label}</span>
                  {n > 0 && <span className={styles.count}>{n}</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className={styles.section}>
          <h3 className={styles.heading}>Connected clients</h3>
          {clients.length === 0 ? (
            <p className={styles.empty}>
              {mode === 'running' ? 'No client is connected. A client drops off this list after 5 minutes without a call.' : 'None while agents are not running.'}
            </p>
          ) : (
            <ul className={styles.clientList}>
              {clients.map((c) => <ClientRow key={c.id} c={c} now={now} onBlock={() => void block(c.name, true)} />)}
            </ul>
          )}
          {state.blockedClients.length > 0 && (
            <div className={styles.blocked}>
              <span className={styles.rowHint}>Blocked:</span>
              {state.blockedClients.map((n) => (
                <span key={n} className={styles.blockedChip}>
                  {n}
                  <button type="button" className={styles.link} onClick={() => void block(n, false)}>Unblock</button>
                </span>
              ))}
            </div>
          )}
        </section>

        <section className={styles.section}>
          <h3 className={styles.heading}>Connect a client</h3>
          <div className={styles.segmented} role="tablist">
            {(['desktop', 'code'] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={client === c}
                className={`${styles.segment} ${client === c ? styles.segmentOn : ''}`}
                onClick={() => { setClient(c); setCopied(false); }}
              >
                {c === 'desktop' ? 'Claude Desktop' : 'Claude Code'}
              </button>
            ))}
          </div>
          <p className={styles.rowHint}>
            {client === 'desktop'
              ? 'Paste this into claude_desktop_config.json, then restart Claude Desktop.'
              : 'Run this once in a terminal.'}
            {' '}Other MCP clients take the same command, arguments and token.
          </p>

          {token ? (
            <div className={styles.snippet}>
              <pre className={styles.code}>{snippet}</pre>
              <button type="button" className={`${styles.copy} ${copied ? styles.copied : ''}`} onClick={copy}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : null}

          <div className={styles.tokenRow}>
            {!state.hasToken || confirmReplace ? (
              <>
                <button type="button" className={styles.primary} onClick={() => void newToken()}>
                  <KeyRound size={13} />
                  {state.hasToken ? 'Replace token' : 'Make a token'}
                </button>
                {confirmReplace && (
                  <>
                    <span className={styles.rowHint}>Clients using the old token stop working.</span>
                    <button type="button" className={styles.link} onClick={() => setConfirmReplace(false)}>Cancel</button>
                  </>
                )}
              </>
            ) : (
              <>
                <button type="button" className={styles.btn} onClick={() => setConfirmReplace(true)}>
                  <KeyRound size={13} />
                  New token
                </button>
                <span className={styles.rowHint}>
                  {token ? 'Shown once. Copy it now.' : 'A token is set. Cord keeps only a hash, so it can\'t be shown again.'}
                </span>
              </>
            )}
          </div>
        </section>

        </div>

        <section className={`${styles.section} ${styles.sideCol}`}>
          <div className={styles.sectionHead}>
            <h3 className={styles.heading}>Activity</h3>
            <div className={styles.segmented}>
              {(['all', 'edits', 'failed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`${styles.segment} ${filter === f ? styles.segmentOn : ''}`}
                  onClick={() => setFilter(f)}
                >
                  {f === 'all' ? 'All' : f === 'edits' ? 'Edits' : 'Failed'}
                </button>
              ))}
            </div>
          </div>
          {names.length > 0 && (
            <div className={styles.chips}>
              {[null, ...names].map((n) => (
                <button
                  key={n ?? '*'}
                  type="button"
                  aria-pressed={byClient === n}
                  className={`${styles.chip} ${styles.chipSmall} ${byClient === n ? styles.chipOn : ''}`}
                  onClick={() => setByClient(n)}
                >
                  {n ?? 'Every client'}
                </button>
              ))}
            </div>
          )}
          {shown.length === 0 ? (
            <p className={styles.empty}>{activity.length === 0 ? 'No agent has called Cord yet.' : 'Nothing here.'}</p>
          ) : (
            <ul className={styles.feed}>
              {shown.map((a) => <Entry key={`${a.at}-${a.tool}-${a.target ?? ''}`} a={a} now={now} onOpenNote={onOpenNote} />)}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function statusTitle(mode: AgentsMode, pausedUntil: number | null, since: number | null, now: number): string {
  switch (mode) {
    case 'deviceOff': return 'Agents are off on this device';
    case 'off': return 'Agents are off';
    case 'paused': return `Paused until ${clockTime(pausedUntil ?? now, now)}`;
    case 'noToken': return 'Make a token to connect a client';
    case 'starting': return 'Starting…';
    case 'running': return since ? `Running since ${clockTime(since, now)}` : 'Running';
  }
}

function statusHint(mode: AgentsMode, port: number | null): string {
  switch (mode) {
    case 'deviceOff': return 'No server runs and nothing listens. Clients are told agents are turned off.';
    case 'off': return 'Turn on "Allow agents" below to start the server.';
    case 'paused': return 'No server runs until then. Clients are told Cord is closed.';
    case 'noToken': return 'Make one under "Connect a client". The server starts once a token exists.';
    case 'starting': return 'The server is starting.';
    case 'running': return `On 127.0.0.1:${port ?? ''}, this computer only. It uses no CPU while no agent calls it.`;
  }
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className={styles.stat}>
      <span className={`${styles.statValue} ${warn ? styles.error : ''}`}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}

function ClientRow({ c, now, onBlock }: { c: AgentClient; now: number; onBlock: () => void }) {
  return (
    <li className={styles.clientRow}>
      <span className={styles.clientDot} />
      <span className={styles.clientMain}>
        <span className={styles.clientName}>{c.name}{c.version && <span className={styles.clientVersion}> {c.version}</span>}</span>
        <span className={styles.rowHint}>
          Connected {relativeTime(c.connectedAt, now)}
          {' · '}{c.lastCall ? `last call ${relativeTime(c.lastCall, now)}` : 'no calls yet'}
          {' · '}{c.calls} {c.calls === 1 ? 'call' : 'calls'}
        </span>
      </span>
      <button type="button" className={styles.btn} onClick={onBlock} title="End its session and refuse it until you unblock it">
        <Ban size={13} />Block
      </button>
    </li>
  );
}

function Entry({ a, now, onOpenNote }: { a: AgentActivity; now: number; onOpenNote: Props['onOpenNote'] }) {
  const fresh = now - a.at < 4000;
  const write = TOOLS.some((t) => t.write && t.name === a.tool);
  return (
    <li className={`${styles.entry} ${fresh ? styles.fresh : ''} ${a.ok ? '' : styles.failed}`}>
      <span className={`${styles.kind} ${write ? styles.kindWrite : ''}`}>{write ? <Pencil size={11} /> : <Eye size={11} />}</span>
      <span className={styles.what}>
        {a.client ?? 'Agent'} {verb(a.tool)}{' '}
        {a.note ? (
          a.note.deleted
            ? <span className={styles.target}>{a.note.title || 'Untitled'} (in trash)</span>
            : <button type="button" className={styles.noteLink} onClick={() => onOpenNote(a.note!.vaultId, a.note!.id)}>{a.note.title || 'Untitled'}</button>
        ) : a.target && a.tool === 'search' ? (
          <span className={styles.target}>“{a.target}”</span>
        ) : a.target && a.tool === 'create_note' ? (
          <span className={styles.target}>{a.target}</span>
        ) : null}
        {a.error && <span className={styles.error}> · {a.error}</span>}
      </span>
      <time className={styles.time} title={new Date(a.at).toLocaleString()}>{relativeTime(a.at, now)}</time>
    </li>
  );
}
