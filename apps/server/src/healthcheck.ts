// Container healthcheck: exits 0 only if /gesund answers 200 within 3 s.
const port = process.env['PORT']?.trim() || '3000';

try {
  const res = await fetch(`http://127.0.0.1:${port}/gesund`, { signal: AbortSignal.timeout(3000) });
  process.exit(res.status === 200 ? 0 : 1);
} catch {
  process.exit(1);
}
