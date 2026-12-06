import { join } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../../..');

// One instance for all cases: loading the full config is the slow part and
// made the first case time out under parallel load.
let eslint: ESLint;
beforeAll(async () => {
  eslint = new ESLint({ cwd: root, overrideConfigFile: join(root, 'eslint.config.js') });
  // Warm up config loading here, under a generous hook timeout.
  await eslint.lintText('', { filePath: join(root, 'apps/web/src/snippet.js') });
}, 60_000);

async function lint(code: string, file = 'apps/web/src/snippet.js'): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, file) });
  return (result?.messages ?? []).map((m) => `${m.ruleId ?? 'parse'}: ${m.message}`);
}

describe('lint rules against silent catches (ADR 0009)', () => {
  it('flags an empty catch block', async () => {
    const msgs = await lint('try { f(); } catch (e) {}\n');
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('flags a catch block that only contains a comment', async () => {
    const msgs = await lint('try { f(); } catch (e) {\n  // ignore\n}\n');
    expect(msgs.join('\n')).toContain('Silent catch');
  });

  it('flags .catch(() => {}) and .catch(() => undefined)', async () => {
    expect((await lint('p.catch(() => {});\n')).join()).toContain('Silent catch');
    expect((await lint('p.catch(() => undefined);\n')).join()).toContain('Silent catch');
    expect((await lint('p.catch(() => void 0);\n')).join()).toContain('Silent catch');
  });

  it('accepts catch blocks that log, rethrow or return', async () => {
    expect(await lint('try { f(); } catch (e) { log(e); }\n')).toEqual([]);
    expect(await lint('try { f(); } catch (e) { throw e; }\n')).toEqual([]);
    expect(await lint('p.catch((e) => log(e));\n')).toEqual([]);
  });
});

describe('lint rule keeping the auth tables private (ADR 0012)', () => {
  it('flags schema.auth* and imported auth tables outside packages/auth', async () => {
    const msgs = await lint('db.select().from(schema.authUser);\n', 'apps/server/src/snippet.js');
    expect(msgs.join()).toContain('private to packages/auth');
    const imp = await lint(
      "import { authUser } from '@kartei/db';\n",
      'apps/server/src/snippet.js',
    );
    expect(imp.join()).toContain('private to packages/auth');
  });

  it('allows them inside packages/auth and other schema tables elsewhere', async () => {
    expect(
      await lint('db.select().from(schema.authUser);\n', 'packages/auth/src/snippet.js'),
    ).toEqual([]);
    expect(await lint('db.select().from(schema.cards);\n', 'apps/server/src/snippet.js')).toEqual(
      [],
    );
  });
});
