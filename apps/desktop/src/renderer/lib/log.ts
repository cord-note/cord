/** The renderer's one console sink; everything else logs through here. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export function log(level: LogLevel, scope: string, message: string, data?: unknown): void {
  const line = `[${scope}] ${message}`;
  if (data === undefined) console[level](line);
  else console[level](line, data);
}
