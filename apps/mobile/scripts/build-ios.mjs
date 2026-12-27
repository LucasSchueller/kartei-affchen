// Builds the iPhone and iPad app, only on a Mac with Xcode 26 or later. See docs/ios-app.md.
//   node scripts/build-ios.mjs simulator    builds without any Apple account, starts the app in a
//                                           simulator and keeps a screenshot in dist/
//   node scripts/build-ios.mjs testflight   builds for devices and uploads to App Store Connect
// `testflight` needs APPLE_TEAM_ID, ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 (or ASC_KEY_P8_FILE).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const mobile = fileURLToPath(new URL('..', import.meta.url));
const root = fileURLToPath(new URL('../../..', import.meta.url));
const { appId } = JSON.parse(readFileSync(`${mobile}/capacitor.config.json`, 'utf8'));
const { version } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
const target = process.argv[2];
if (target !== 'simulator' && target !== 'testflight') throw new Error('simulator or testflight?');

const secret = (name) => {
  const file = process.env[`${name}_FILE`];
  const value = file ? readFileSync(file, 'utf8') : process.env[name];
  if (!value?.trim()) throw new Error(`${name} is missing (docs/ios-app.md)`);
  return value.trim();
};
// Read first: a missing entry should not show up after a long build.
const apple =
  target === 'testflight'
    ? {
        team: secret('APPLE_TEAM_ID'),
        key: secret('ASC_KEY_ID'),
        issuer: secret('ASC_ISSUER_ID'),
        p8: secret('ASC_KEY_P8'),
      }
    : null;
// Apple takes every build number once per version; the number of the workflow run always grows.
const build = process.env.KARTEI_BUILD ?? '1';
if (!/^[1-9]\d{0,8}$/.test(build)) throw new Error(`no build number: ${build}`);

const run = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const work = mkdtempSync(join(tmpdir(), 'kartei-ios-'));
const dist = `${mobile}/dist`;
mkdirSync(dist, { recursive: true });

try {
  const app = `${mobile}/ios/App`;
  run(app, 'xcrun', [
    'swiftc',
    'App/FileNames.swift',
    '../checks/main.swift',
    '-o',
    `${work}/checks`,
  ]);
  run(app, `${work}/checks`, []);

  run(root, 'pnpm', ['exec', 'turbo', 'run', 'build', '--filter=@kartei/web^...']);
  run(root, 'pnpm', ['--filter', '@kartei/web', 'run', 'build:app']);
  run(mobile, 'pnpm', ['exec', 'cap', 'sync', 'ios']);

  const xcodebuild = (...args) => run(app, 'xcodebuild', args);
  const project = ['-project', 'App.xcodeproj', '-scheme', 'App', '-derivedDataPath', `${work}/dd`];
  const versions = [`MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${build}`];

  if (apple === null) {
    xcodebuild(
      ...project,
      ...['-configuration', 'Debug', '-destination', 'generic/platform=iOS Simulator'],
      // An ad hoc signature: without one the keychain refuses the app, even in the simulator.
      ...[...versions, 'CODE_SIGN_IDENTITY=-', 'CODE_SIGNING_REQUIRED=NO', 'build'],
    );
    await tryInSimulator(`${work}/dd/Build/Products/Debug-iphonesimulator/App.app`);
  } else {
    upload(xcodebuild, project, versions);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

async function tryInSimulator(app) {
  const list = JSON.parse(
    execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], {
      encoding: 'utf8',
    }),
  );
  const phone = Object.entries(list.devices)
    .filter(([runtime]) => runtime.includes('.iOS-'))
    .flatMap(([, devices]) => devices)
    .findLast((d) => d.name.startsWith('iPhone'));
  if (!phone) throw new Error('no iPhone simulator installed');
  const simctl = (...args) => run(mobile, 'xcrun', ['simctl', ...args]);
  simctl('bootstatus', phone.udid, '-b');
  try {
    simctl('install', phone.udid, app);
    simctl('launch', phone.udid, appId);
    await wait(20_000);
    const picture = `${dist}/ios-simulator.png`;
    simctl('io', phone.udid, 'screenshot', picture);
    // Fails if the app is no longer running.
    const running = execFileSync('xcrun', ['simctl', 'spawn', phone.udid, 'launchctl', 'list'], {
      encoding: 'utf8',
    });
    if (!running.includes(`UIKitApplication:${appId}`)) throw new Error('the app has crashed');
    console.log(`\nThe app runs on ${phone.name}: ${picture}`);
  } finally {
    simctl('shutdown', phone.udid);
  }
}

function upload(xcodebuild, project, versions) {
  const keyFile = `${work}/AuthKey_${apple.key}.p8`;
  writeFileSync(keyFile, `${apple.p8}\n`, { mode: 0o600 });
  const archive = `${work}/App.xcarchive`;
  // Signed for real only while exporting: Apple keeps the certificate and signs in its cloud, so
  // no certificate has to be stored anywhere. A normal signature here would create a new
  // development certificate on every fresh Mac.
  xcodebuild(
    ...project,
    ...['-configuration', 'Release', '-destination', 'generic/platform=iOS'],
    ...['-archivePath', archive, ...versions, `DEVELOPMENT_TEAM=${apple.team}`],
    ...['CODE_SIGN_STYLE=Automatic', 'CODE_SIGN_IDENTITY=-', 'AD_HOC_CODE_SIGNING_ALLOWED=YES'],
    'archive',
  );
  const options = `${work}/export.plist`;
  writeFileSync(
    options,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>${apple.team}</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>testFlightInternalTestingOnly</key><false/>
</dict></plist>
`,
  );
  xcodebuild(
    ...['-exportArchive', '-archivePath', archive, '-exportOptionsPlist', options],
    ...['-exportPath', `${work}/export`, '-allowProvisioningUpdates'],
    ...['-authenticationKeyPath', keyFile, '-authenticationKeyID', apple.key],
    ...['-authenticationKeyIssuerID', apple.issuer],
  );
  console.log(`\nVersion ${version} (${build}) is on its way to TestFlight.`);
}
