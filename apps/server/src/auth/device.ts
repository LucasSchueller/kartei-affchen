/** Browser and system from a User-Agent; `null` where unknown. The web app translates them. */
export interface DeviceInfo {
  browser: string | null;
  system: string | null;
}

export function describeDevice(userAgent: string | null): DeviceInfo {
  if (userAgent === null || userAgent.trim() === '') return { browser: null, system: null };
  const ua = userAgent;
  const browser = /Edg(?:e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\/|FxiOS\//.test(ua)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  // iPadOS reports itself as a Mac (accepted, ADR 0012 / plan M5).
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Macintosh|Mac OS X/.test(ua)
            ? 'Mac'
            : /Linux|X11/.test(ua)
              ? 'Linux'
              : null;
  return { browser, system };
}
