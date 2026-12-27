// Builds the Android app: web files, `cap sync`, Gradle. See docs/android-app.md.
//   node scripts/build-apk.mjs [debug|release]
// Needs ANDROID_HOME, Java 21 and Node 24. A release needs KARTEI_KEYSTORE and
// KARTEI_KEYSTORE_PASSWORD (or KARTEI_KEYSTORE_PASSWORD_FILE).
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const mobile = fileURLToPath(new URL('..', import.meta.url));
const root = fileURLToPath(new URL('../../..', import.meta.url));
const type = process.argv[2] ?? 'release';
if (type !== 'debug' && type !== 'release') throw new Error(`unknown build type: ${type}`);
const env = { ...process.env };
if (type === 'release') {
  if (!env.KARTEI_KEYSTORE) throw new Error('KARTEI_KEYSTORE is missing');
  if (!env.KARTEI_KEYSTORE_PASSWORD) {
    if (!env.KARTEI_KEYSTORE_PASSWORD_FILE) throw new Error('KARTEI_KEYSTORE_PASSWORD is missing');
    env.KARTEI_KEYSTORE_PASSWORD = readFileSync(env.KARTEI_KEYSTORE_PASSWORD_FILE, 'utf8').trim();
  }
}

const { version } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
// Android only installs an update with a higher number: 1.2.3 build 4 becomes 1020304.
const build = Number(env.KARTEI_BUILD ?? 0);
const parts = version.split('.').map(Number);
if (parts.length !== 3 || [...parts, build].some((n) => !Number.isInteger(n) || n < 0 || n > 99)) {
  throw new Error(`no version code for ${version} build ${build}`);
}
const code = [...parts, build].reduce((sum, n) => sum * 100 + n, 0);

const run = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, env, stdio: 'inherit' });
run(root, 'pnpm', ['exec', 'turbo', 'run', 'build', '--filter=@kartei/web^...']);
run(root, 'pnpm', ['--filter', '@kartei/web', 'run', 'build:app']);
run(mobile, 'pnpm', ['exec', 'cap', 'sync', 'android']);
const task = type === 'release' ? 'Release' : 'Debug';
run(`${mobile}/android`, './gradlew', [
  `:app:test${task}UnitTest`,
  `:app:assemble${task}`,
  `-PkarteiVersionCode=${code}`,
  `-PkarteiVersionName=${version}${build > 0 ? `-${build}` : ''}`,
  '--console=plain',
]);

mkdirSync(`${mobile}/dist`, { recursive: true });
const out = `${mobile}/dist/kartei-affchen-${version}${build > 0 ? `-${build}` : ''}${type === 'debug' ? '-debug' : ''}.apk`;
copyFileSync(`${mobile}/android/app/build/outputs/apk/${type}/app-${type}.apk`, out);
console.log(`\n${out} (version code ${code})`);
