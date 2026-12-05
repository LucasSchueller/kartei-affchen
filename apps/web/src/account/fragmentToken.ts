/**
 * Reads the token from the URL fragment (`#t=...`) and removes it from the address bar, so it
 * neither stays in the history nor in a shared screenshot (fragments never reach the server).
 */
export function readFragmentToken(
  loc: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState' | 'state'>,
): string | null {
  const token = new URLSearchParams(loc.hash.replace(/^#/, '')).get('t');
  if (loc.hash !== '') history.replaceState(history.state, '', `${loc.pathname}${loc.search}`);
  return token !== null && token !== '' ? token : null;
}
