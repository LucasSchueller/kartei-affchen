export type Level = 'debug' | 'info' | 'warn' | 'error';
export type Fields = Record<string, string | number | boolean | null>;

export interface SerializedError {
  name: string;
  code?: string;
  message: string;
  stack?: string;
}

export interface LogEntry {
  t: string;
  level: Level;
  scope: string;
  msg: string;
  fields: Fields;
  err?: SerializedError;
}

/** Spec type `Fields & { err?: unknown }` is unsatisfiable under an index signature; values are sanitized at runtime. */
export type ErrFields = { err?: unknown } & Record<string, unknown>;

export interface LogSink {
  write(e: LogEntry): void;
}

export interface Logger {
  debug(msg: string, f?: Fields): void;
  info(msg: string, f?: Fields): void;
  warn(msg: string, f?: ErrFields): void;
  error(msg: string, f?: ErrFields): void;
  child(bound: Fields & { scope?: string }): Logger;
}
