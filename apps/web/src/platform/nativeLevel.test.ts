import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const mobile = resolve(import.meta.dirname, '../../../mobile');
const json = (path: string): unknown => JSON.parse(readFileSync(resolve(mobile, path), 'utf8'));

/*
 * An installed APK keeps its native part while the web app updates itself (ADR 0043). If this test
 * fails, the native part changed: write the new list into `apps/mobile/native.json`, and raise
 * `level` if the web app needs the change. Then installed apps wait for a new APK instead of
 * loading a web app that calls something they do not have.
 */
it('apps/mobile/native.json knows the native part of the app', () => {
  const recorded = json('native.json') as { level: number; plugins: Record<string, unknown> };
  const found: Record<string, unknown> = {};
  const { dependencies } = json('package.json') as { dependencies: Record<string, string> };
  for (const name of Object.keys(dependencies)) {
    if (name === '@capacitor/ios') continue;
    found[name] = (json(`node_modules/${name}/package.json`) as { version: string }).version;
  }
  const java = resolve(mobile, 'android/app/src/main/java/de/amoplex/kartei');
  for (const file of readdirSync(java)) {
    const source = readFileSync(resolve(java, file), 'utf8');
    const plugin = /@CapacitorPlugin\(name = "(\w+)"/.exec(source)?.[1];
    if (plugin === undefined) continue;
    found[plugin] = [...source.matchAll(/@PluginMethod\s+public void (\w+)/g)].map((m) => m[1]);
  }
  expect(recorded.plugins).toEqual(found);
  expect(recorded.level).toBeGreaterThanOrEqual(1);
});
