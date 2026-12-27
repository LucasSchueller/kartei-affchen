/** URL parameters of `/karten`. */
export interface BrowserSearch {
  q?: string;
  stapel?: string;
  typ?: string;
  ebene?: 'kern' | 'vertiefung';
  status?: string;
}

/** Search of the card browser a page was opened from, so the way back keeps its hits. */
export interface FromBrowser {
  liste?: BrowserSearch;
}

export function validateFromBrowser(search: Record<string, unknown>): FromBrowser {
  const { liste } = search;
  return typeof liste === 'object' && liste !== null
    ? { liste: validateBrowserSearch(liste as Record<string, unknown>) }
    : {};
}

/** The router parses `?q=123` as a number, so numbers and booleans become text again. */
export function validateBrowserSearch(search: Record<string, unknown>): BrowserSearch {
  const out: BrowserSearch = {};
  const text = (key: string): string => {
    const v = search[key];
    return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
      ? String(v)
      : '';
  };
  if (text('q')) out.q = text('q');
  if (text('stapel')) out.stapel = text('stapel');
  if (text('typ')) out.typ = text('typ');
  if (text('status')) out.status = text('status');
  const tier = text('ebene');
  if (tier === 'kern' || tier === 'vertiefung') out.ebene = tier;
  return out;
}
