/**
 * Reads the `?error=` the server redirected back with after Google's round trip and removes it
 * from the address bar (a reload must not show it again). `null` when there is none.
 */
export function takeOAuthError(
  location: Pick<Location, 'search' | 'pathname' | 'hash'>,
  history: Pick<History, 'replaceState' | 'state'>,
): string | null {
  const params = new URLSearchParams(location.search);
  const error = params.get('error');
  if (error === null) return null;
  params.delete('error');
  const rest = params.toString();
  history.replaceState(
    history.state,
    '',
    `${location.pathname}${rest === '' ? '' : `?${rest}`}${location.hash}`,
  );
  return error;
}
