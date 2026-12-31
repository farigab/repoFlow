import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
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
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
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
    let state;
    window.acquireVsCodeApi = () => ({
      getState: () => state, setState: next => { state = next; },
      postMessage(message) {
        window.messages.push(message);
        const { type, payload } = message;
        if (type === 'ready') {
          send('githubAuthStatus', { connected: true, accountLabel: 'test', avatarId: '123' });
          send('graphSnapshot', {
            repoRoot: repo.root, generatedAt: new Date().toISOString(), rows: [], branches: [], maxLane: 0, worktreeHeads: [],
            filters: { limit: 200, includeRemotes: true }, hasMore: false,
            localChanges: { currentBranch: 'main', ahead: 0, behind: 0, conflicted: [], rebaseBackups: [], unstaged: mode === 'ignore' ? [{ path: 'debug.log', indexStatus: '?', workTreeStatus: '?' }] : [],
              staged: Array.from({ length: mode === 'ignore' ? 0 : 5000 }, (_, i) => ({ path: 'dir/f' + i + '.ts', indexStatus: 'M', workTreeStatus: ' ' })) }
          });
        }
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
