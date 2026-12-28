/** `scheme:` at the start of an address; without one it is read as a web address. */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Normalized http(s) address, or `undefined` if the text is none. Addresses also come from
 * imported packages, so other schemes (`javascript:`, `data:`) and addresses with a user name,
 * which can feign another host (`https://bank.example@evil.example`), are refused.
 */
export function webUrl(value: string | undefined): string | undefined {
  const text = value?.trim() ?? '';
  if (text === '') return undefined;
  const address = SCHEME.test(text) ? text : `https://${text}`;
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  if (url.username !== '' || url.password !== '') return undefined;
  return url.href;
}
