let last: unknown;

/** The most recent error shown to the user; the report view lists it first. */
export function setLastError(error: unknown): void {
  last = error;
}

export function getLastError(): unknown {
  return last;
}
