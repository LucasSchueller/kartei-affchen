import { describe, expect, it } from 'vitest';
import { webUrl } from './webUrl';

describe('webUrl', () => {
  it('keeps web addresses and completes a missing scheme', () => {
    expect(webUrl(' https://example.org/a.pdf#page=3 ')).toBe('https://example.org/a.pdf#page=3');
    expect(webUrl('http://example.org')).toBe('http://example.org/');
    expect(webUrl('www.example.org/buch')).toBe('https://www.example.org/buch');
  });
  it.each([
    undefined,
    '',
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'https://bank.example@evil.example/',
    'bank.example@evil.example',
    'zwei Wörter',
  ])('refuses %j', (value) => {
    expect(webUrl(value)).toBeUndefined();
  });
});
