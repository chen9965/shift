import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectNativeDirectoryPicker,
  resolveDefaultDataDir,
  resolveWebRoot,
} from '../dist/core/native-ui.js';
import { startShift } from '../dist/server/index.js';
import { createShiftClient, extractBootstrapToken } from './helpers/shift-client.mjs';

function makeTempDir(prefix) {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

test('native-ui: resolves OS-specific default data dirs and respects SHIFT_DATA_DIR / XDG_DATA_HOME', () => {
  assert.equal(
    resolveDefaultDataDir({ platform: 'darwin', env: {}, homeDir: '/Users/alice' }),
    '/Users/alice/Library/Application Support/Shift/data',
  );
  assert.equal(
    resolveDefaultDataDir({ platform: 'win32', env: { APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, homeDir: 'C:\\Users\\alice' }),
    'C:\\Users\\alice\\AppData\\Roaming\\Shift\\data',
  );
  assert.equal(
    resolveDefaultDataDir({ platform: 'linux', env: {}, homeDir: '/home/alice' }),
    '/home/alice/.local/share/shift/data',
  );
  assert.equal(
    resolveDefaultDataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/srv/xdg' }, homeDir: '/home/alice' }),
    '/srv/xdg/shift/data',
  );
  assert.equal(
    resolveDefaultDataDir({ platform: 'linux', env: { SHIFT_DATA_DIR: '/tmp/custom-shift-data' }, homeDir: '/home/alice' }),
    path.resolve('/tmp/custom-shift-data'),
  );
  assert.equal(detectNativeDirectoryPicker('darwin', {}), 'osascript');
  assert.equal(detectNativeDirectoryPicker('win32', {}), 'powershell');
  assert.equal(detectNativeDirectoryPicker('linux', {}), null);

  const pkgDir = makeTempDir('shift-pkg-webroot-');
  try {
    const fakeDist = path.join(pkgDir, 'dist');
    const stagedWeb = path.join(fakeDist, 'web-dist');
    fs.mkdirSync(stagedWeb, { recursive: true });
    fs.writeFileSync(path.join(stagedWeb, 'index.html'), '<!doctype html><title>Shift</title>', 'utf8');
    assert.equal(resolveWebRoot({ moduleDir: fakeDist, cwd: pkgDir, env: {} }), stagedWeb);
  } finally {
    fs.rmSync(pkgDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('language survives a service restart while invalid and conflicting updates are rejected', async () => {
  const dataDir = makeTempDir('shift-lang-');
  const key = '/api/view-state/locale';
  let client = await createShiftClient({dataDir});
  try {
    assert.deepEqual(await client.getJson(key), {key:'locale',value:null,revision:0});
    assert.deepEqual(await client.postJson(key,{value:'en',expectedRevision:0}), {key:'locale',value:'en',revision:1});
    await client.close();
    client = null;
    client = await createShiftClient({dataDir});
    assert.deepEqual(await client.getJson(key), {key:'locale',value:'en',revision:1});
    assert.equal((await client.post(key,{value:'fr',expectedRevision:1})).status,400);
    assert.equal((await client.post(key,{value:'zh-CN',expectedRevision:0})).status,409);
    assert.deepEqual(await client.postJson(key,{value:'zh-CN',expectedRevision:1}), {key:'locale',value:'zh-CN',revision:2});
    assert.equal((await client.get('/api/view-state/unknown')).status,400);
  } finally {
    await client?.close();
    fs.rmSync(dataDir, { recursive:true, force:true, maxRetries:5, retryDelay:100 });
  }
});

test('web mode: startShift pre-grants initialWorkspaces, exposes defaultWorkspace, and still blocks ungranted dirs', async () => {
  const dataDir = makeTempDir('shift-web-data-');
  const grantedDir = makeTempDir('shift-web-ws-');
  const ungrantedDir = makeTempDir('shift-web-other-');
  const client = await createShiftClient({
    dataDir,
    initialWorkspaces: [grantedDir],
  });
  try {
    const state = await client.get('/api/state');
    assert.equal(state.status, 200);
    assert.equal(state.data.defaultWorkspace, fs.realpathSync.native(grantedDir));

    const okSession = await client.post('/api/sessions', {
      connectionId: 'codex',
      workspacePath: grantedDir,
    });
    assert.equal(okSession.status, 200);
    assert.equal(okSession.data.workspacePath, fs.realpathSync.native(grantedDir));

    const blocked = await client.post('/api/sessions', {
      connectionId: 'codex',
      workspacePath: ungrantedDir,
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.error?.code, 'workspace_grant');
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    fs.rmSync(grantedDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    fs.rmSync(ungrantedDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('web mode: startShift validates non-directory initialWorkspaces cleanly', async () => {
  const dataDir = makeTempDir('shift-web-invalid-');
  const filePath = path.join(dataDir, 'not-a-dir.txt');
  fs.writeFileSync(filePath, 'hello', 'utf8');
  await assert.rejects(
    () => startShift({ dataDir, initialWorkspaces: [filePath] }),
    /需要一个文件夹/,
  );
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('cli: cross-platform local web mode auto-detects webRoot, bootstraps session, and serves UI', async () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const detectedWebRoot = resolveWebRoot({ moduleDir: path.join(repoRoot, 'dist'), cwd: repoRoot });
  let fallbackWebRoot = null;
  if (!detectedWebRoot) {
    fallbackWebRoot = makeTempDir('shift-cli-webroot-');
    fs.writeFileSync(path.join(fallbackWebRoot, 'index.html'), '<!doctype html><title>Shift</title>', 'utf8');
  }

  const dataDir = makeTempDir('shift-cli-data-');
  const wsDir = makeTempDir('shift-cli-ws-');
  const cliArgs = [
    path.join(repoRoot, 'dist/cli.js'),
    '--data-dir',
    dataDir,
    '--workspace',
    wsDir,
    '--print-url',
    '--no-open',
    ...(fallbackWebRoot ? ['--web-root', fallbackWebRoot] : []),
  ];
  const child = spawn(process.execPath, cliArgs, {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    const launchUrl = await new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => reject(new Error(`CLI timed out. stderr=${stderr}`)), 10_000);
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
        const line = stdout.split(/\r?\n/).find((l) => l.startsWith('http://127.0.0.1:'));
        if (line) {
          clearTimeout(timer);
          resolve(line.trim());
        }
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`CLI exited early with code ${code}: ${stderr}`));
      });
    });

    const parsed = new URL(launchUrl);
    const token = extractBootstrapToken(launchUrl);

    const htmlRes = await fetch(parsed.origin + '/');
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /<!doctype html>/i);

    const bootRes = await fetch(parsed.origin + '/api/bootstrap', {
      method: 'POST',
      headers: { Origin: parsed.origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(bootRes.status, 200);
    const cookie = (bootRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie);

    const stateRes = await fetch(parsed.origin + '/api/state', {
      headers: { Cookie: cookie },
    });
    assert.equal(stateRes.status, 200);
    const stateBody = await stateRes.json();
    assert.equal(stateBody.data.defaultWorkspace, fs.realpathSync.native(wsDir));
  } finally {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await exited;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    fs.rmSync(wsDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    if (fallbackWebRoot) {
      fs.rmSync(fallbackWebRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
});
