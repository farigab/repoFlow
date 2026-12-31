import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

let browser;
let html;
before(async () => {
  const executablePath = [process.env.CHROME_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
    .find(file => file && existsSync(file));
  assert(executablePath, 'Set CHROME_PATH to an installed Chrome, Chromium or Edge executable.');
  const renderer = await build({
    entryPoints: ['src/presentation/webview/GitGraphRenderer.ts'], write: false, bundle: true, platform: 'node', format: 'esm',
    plugins: [{ name: 'mock-vscode', setup(builder) {
      builder.onResolve({ filter: /^vscode$/ }, () => ({ namespace: 'mock', path: 'vscode' }));
      builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: "export const Uri = { joinPath: (...parts) => parts.join('/') }" }));
    } }]
  });
  const { renderHtml } = await import('data:text/javascript;base64,' + Buffer.from(renderer.outputFiles[0].contents).toString('base64'));
  html = renderHtml('https://webview.test', { asWebviewUri: path => path, cspSource: "'self'" });
  browser = await chromium.launch({ executablePath, headless: true });
});
after(async () => browser?.close());

async function open(t, mode = 'offline') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, timezoneId: 'UTC', locale: 'en-US' });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://webview.test') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (/^\/dist\/webview\/[\w.-]+\.(js|css)$/.test(url.pathname)) return route.fulfill({ path: url.pathname.slice(1) });
    return route.abort();
  });
  await page.addInitScript(mode => {
    const repo = { root: '/demo', slug: 'demo/example', remote: 'origin' };
    window.messages = [];
    const send = (type, payload) => setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: { type, payload } })), 0);
    const rows = Array.from({ length: 90 }, (_, row) => ({
      row, lane: 0, connections: [], commit: {
        hash: String(row + 1).padStart(40, '0'), shortHash: String(row + 1).padStart(8, '0'),
        authorName: 'Demo', authorEmail: 'demo@example.com', authoredAt: '2026-01-10T12:00:00Z',
        subject: 'Change ' + (row + 1), refs: [], parentHashes: []
      }
    }));
    let state;
    window.acquireVsCodeApi = () => ({
      getState: () => state, setState: next => { state = next; },
      postMessage(message) {
        window.messages.push(message);
        const { type, payload } = message;
        if (type === 'ready') {
          send('githubAuthStatus', { connected: true, accountLabel: 'test', avatarId: '123' });
          window.snapshot = {
            repoRoot: repo.root, generatedAt: new Date().toISOString(), rows: mode === 'history' ? rows : mode === 'visual' ? rows.slice(0, 5) : [], branches: [], maxLane: 0, worktreeHeads: [],
            filters: { limit: 200, includeRemotes: true }, hasMore: false,
            localChanges: { currentBranch: 'main', ahead: 0, behind: 0, conflicted: [], rebaseBackups: [], unstaged: ['ignore', 'visual'].includes(mode) ? [{ path: 'debug.log', indexStatus: '?', workTreeStatus: '?' }] : [],
              staged: Array.from({ length: ['ignore', 'visual'].includes(mode) ? 0 : 5000 }, (_, i) => ({ path: 'dir/f' + i + '.ts', indexStatus: 'M', workTreeStatus: ' ' })) }
          };
          send('graphSnapshot', window.snapshot);
        }
        if (type === 'selectCommit') send('commitDetail', {
          ...rows.find(r => r.commit.hash === payload.commitHash).commit, body: 'Description', files: [],
          stats: { additions: 0, deletions: 0, filesChanged: 0 }
        });
        if (type === 'githubPulls') {
          const first = window.messages.filter(m => m.type === type).length === 1;
          send('githubPage', { request: payload.request, repositories: [repo], selected: repo, pulls: [], more: false,
            ...(first ? { error: 'Temporary outage', transient: true, limited: mode === 'limited' } : {}) });
        }
      }
    });
  }, mode);
  await page.goto('https://webview.test/');
  await page.locator('#github-history').waitFor();
  return page;
}

test('Local Changes virtualizes 5000 files, supports shift selection and opens Smart Commit', async t => {
  const page = await open(t);
  await page.locator('.graph-row--working').click();
  const rows = page.locator('.change-item');
  await rows.first().waitFor();
  assert.ok(await rows.count() < 100);
  await rows.nth(0).getByRole('checkbox').click();
  await rows.nth(2).getByRole('checkbox').click({ modifiers: ['Shift'] });
  await page.getByText('Unstage selected (3)').click();
  const batch = await page.evaluate(() => window.messages.find(m => m.type === 'localBatch').payload);
  assert.deepEqual(batch.paths, ['dir/f0.ts', 'dir/f1.ts', 'dir/f2.ts']);
  await page.locator('.changes-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.locator('[aria-posinset="5000"]').waitFor();
  await page.locator('.changes__commit-btn').click();
  await page.getByLabel('Commit type').selectOption('fix');
  await page.getByPlaceholder('Summary and optional description').fill('recover');
  await page.getByText('fix: recover').waitFor();
});

test('GitHub resumes the failed list read when connectivity returns', async t => {
  const page = await open(t);
  await page.locator('#github-history').click();
  await page.getByText('Temporary outage').waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText('No open pull requests.').waitFor();
  assert.equal(await page.evaluate(() => window.messages.filter(m => m.type === 'githubPulls').length), 2);
});

test('an online event does not override GitHub rate limits', async t => {
  const page = await open(t, 'limited');
  await page.locator('#github-history').click();
  await page.getByText('Temporary outage').waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('.gh-back').click();
  await page.locator('#github-history').waitFor();
  assert.equal(await page.evaluate(() => window.messages.filter(m => m.type === 'githubPulls').length), 1);
});

test('untracked files open Git Ignore Manager for the current repository', async t => {
  const page = await open(t, 'ignore');
  await page.locator('.graph-row--working').click();
  await page.getByRole('button', { name: 'Ignore debug.log' }).click();
  const action = await page.evaluate(() => window.messages.find(message => message.type === 'workspaceTool'));
  assert.deepEqual(action.payload, { root: '/demo', tool: 'ignore', path: 'debug.log' });
});

test('Uncommitted changes toggles Local Changes on repeated clicks', async t => {
  const page = await open(t, 'ignore');
  const row = page.locator('.graph-row--working');
  const panel = page.locator('.changes-scroll');
  await row.click();
  await panel.waitFor();
  await row.click();
  await panel.waitFor({ state: 'detached' });
  await row.click();
  await panel.waitFor();
});

test('History routes repository tools from a narrow menu', async t => {
  const page = await open(t);
  await page.setViewportSize({ width: 520, height: 640 });
  await page.locator('.graph-row--working').click();
  await page.locator('.changes-scroll').waitFor();
  for (const [name, tool] of [['Git Bisect', 'bisect'], ['Submodule Manager', 'submodules']]) {
    await page.getByRole('button', { name: 'More Actions' }).click();
    await page.getByRole('button', { name }).click();
    assert.deepEqual(await page.evaluate(() => window.messages.filter(m => m.type === 'workspaceTool').at(-1).payload), { root: '/demo', tool });
  }
});

test('History keeps a selection through background refresh and exits branch focus', async t => {
  const page = await open(t, 'history');
  await page.locator('.repo-status-banner').getByRole('button', { name: 'Focus Mode' }).click();
  assert.equal(await page.evaluate(() => window.messages.at(-1).payload.tool), 'focus');
  const selected = page.locator('[data-hash]').first();
  await selected.click();
  await page.locator('.details__revision').waitFor();
  await page.evaluate(() => {
    const snapshot = window.snapshot;
    const send = (type, payload) => window.dispatchEvent(new MessageEvent('message', { data: { type, payload } }));
    send('graphSnapshot', { ...snapshot, rows: [], filters: { ...snapshot.filters, focusRef: 'refs/heads/topic' } });
    send('busy', { value: true, jobs: [{ id: 1, label: 'Fetching...' }, { id: 2, label: 'Staging demo' }] });
  });
  await page.getByText('Staging demo').waitFor();
  assert.equal(await page.locator('.git-job').count(), 2);
  await page.getByRole('button', { name: 'Exit focus' }).click();
  assert.equal(await page.evaluate(() => window.messages.at(-1).payload.tool), 'exitFocus');
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'graphSnapshot', payload: window.snapshot } })));
  await page.locator('[data-hash][aria-pressed=true]').waitFor();
  assert.equal(await page.evaluate(() => window.messages.filter(m => m.type === 'selectCommit').length), 1);
});

test('scroll and independent split sizes survive screen changes', async t => {
  const page = await open(t, 'history');
  await page.locator('.graph-row--working').click();
  const divider = page.getByRole('separator', { name: 'Resize History' });
  await divider.press('ArrowLeft');
  assert.equal(await divider.getAttribute('aria-valuenow'), '60');
  await page.setViewportSize({ width: 900, height: 680 });
  await page.locator('.resizer[aria-orientation=horizontal]').waitFor();
  await divider.press('ArrowDown');
  assert.equal(await divider.getAttribute('aria-valuenow'), '47');
  for (const selector of ['.changes-scroll', '.graph__viewport']) {
    await page.locator(selector).evaluate(el => { el.scrollTop = 650; });
  }
  await page.locator('[aria-posinset="1"]').waitFor({ state: 'detached' });
  await page.locator('#github-history').click();
  await page.locator('.gh-back').click();
  await page.locator('.changes-scroll').waitFor();
  for (const selector of ['.changes-scroll', '.graph__viewport']) {
    assert.equal(await page.locator(selector).evaluate(el => el.scrollTop), 650);
  }
  await page.reload();
  await page.locator('.graph-row--working').click();
  assert.equal(await divider.getAttribute('aria-valuenow'), '47');
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.locator('.resizer[aria-orientation=vertical]').waitFor();
  assert.equal(await divider.getAttribute('aria-valuenow'), '60');
  await divider.dblclick();
  assert.equal(await divider.getAttribute('aria-valuenow'), '62');
});

for (const theme of ['light', 'dark']) test('visual regression · History and Local Changes · ' + theme, async t => {
  const page = await open(t, 'visual');
  await page.setViewportSize({ width: 1240, height: 600 });
  await page.evaluate(theme => {
    const light = theme === 'light';
    document.body.className = 'vscode-' + theme;
    const colors = {
      'editor-background': light ? '#ffffff' : '#1e1e1e', 'sideBar-background': light ? '#f3f3f3' : '#252526',
      'editor-foreground': light ? '#252526' : '#dedede', descriptionForeground: light ? '#555555' : '#ababab',
      'input-background': light ? '#ffffff' : '#303030', 'input-foreground': light ? '#222222' : '#ffffff',
      'button-background': '#007acc', 'button-foreground': '#ffffff', 'focusBorder': '#007acc',
      'font-family': 'Arial, sans-serif', 'font-size': '13px'
    };
    for (const [name, value] of Object.entries(colors)) document.documentElement.style.setProperty('--vscode-' + name, value);
  }, theme);
  await page.locator('.graph-row--working').click();
  await page.locator('.change-item').waitFor();
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  const actual = await page.screenshot({ animations: 'disabled' });
  const file = 'scripts/visual/history-' + theme + '.png';
  if (process.env.UPDATE_VISUALS === '1') {
    await mkdir('scripts/visual', { recursive: true });
    await writeFile(file, actual);
  }
  const expected = await readFile(file);
  // Compare averaged 10px tiles to tolerate platform-specific glyph rasterization.
  const changed = await page.evaluate(async images => {
    const samples = await Promise.all(images.map(async bytes => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))]));
      const ctx = new OffscreenCanvas(124, 60).getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, 124, 60);
      return ctx.getImageData(0, 0, 124, 60).data;
    }));
    let count = 0;
    for (let i = 0; i < samples[0].length; i += 4) {
      if ([0, 1, 2].some(j => Math.abs(samples[0][i+j] - samples[1][i+j]) > 24)) count++;
    }
    return count;
  }, [expected, actual].map(buffer => buffer.toString('base64')));
  if (changed > 75) {
    await mkdir('out-test', { recursive: true });
    await writeFile('out-test/history-' + theme + '.png', actual);
    assert.fail(changed + ' visual tiles changed. Inspect out-test/history-' + theme + '.png');
  }
});
