/** What a worker may tell about a failure: class and stack frames, never the message (content). */
export interface WorkerErrorDetail {
  name: string;
  frames: string;
}

const MAX_FRAMES = 12;

/** Runs in the worker. The last cause is the interesting one, wrappers are ours. */
export function describeWorkerError(e: unknown): WorkerErrorDetail {
  let cur = e;
  for (let i = 0; i < 5 && cur instanceof Error && cur.cause instanceof Error; i++) cur = cur.cause;
  if (!(cur instanceof Error)) return { name: 'unknown', frames: '' };
  const frames = (cur.stack ?? '')
    .split('\n')
    // Chromium: "    at fn (url:1:2)", Safari and Firefox: "fn@url:1:2"
    .filter((l) => /^\s+at .+:\d+:\d+\)?$/.test(l) || /^[^\s@]*@\S+:\d+:\d+$/.test(l))
    .slice(0, MAX_FRAMES);
  return { name: cur.name, frames: frames.join('\n') };
}
