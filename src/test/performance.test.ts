import { withGitWrite, writeCommand } from '../infrastructure/git/GitWrites';
import { GitCache } from '../infrastructure/git/GitCache';
import { SharedGitReads } from '../infrastructure/git/SharedGitReads';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { GitHubRequests } from '../presentation/webview/GitHubRequests';
import { details, pullFiles } from '../presentation/webview/PullData';
import { GitFetchCoordinator } from '../application/fetch/GitFetchCoordinator';
import { RefreshCoordinator } from '../application/refresh/RefreshCoordinator';
import type { GitRepository } from '../core/ports/GitRepository';

const output = { appendLine() {} };
const url = 'https://example.invalid/repo/pulls';

test('Concurrent consumers share reads and receive independent response bodies', async () => {
  let calls = 0;
  const pool = new GitHubRequests(() => {}, async () => {
    calls++;
    await wait(5);
    return Response.json([1]);
  });
  const abort = new AbortController();
  const cancelled = pool.request(url, { signal: abort.signal });
  const valid = [pool.request(url, {}), pool.request(url, {})];
  abort.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.deepEqual(await Promise.all(valid.map(async response => (await response).json())), [[1], [1]]);
  assert.equal(calls, 1);
});

test('GitHub pool caps concurrency and never combines writes', async () => {
  let peak = 0, active = 0, calls = 0;
  const pool = new GitHubRequests(() => {}, async () => {
    calls++;
    peak = Math.max(peak, ++active);
    await wait(5);
    active--;
    return Response.json({});
  });
  await Promise.all(Array.from({ length: 12 }, () => pool.request(url, { method: 'POST', body: '{}' })));
  assert.equal(calls, 12);
  assert.equal(peak, 4);
});

test('ETag validation preserves pagination headers and writes invalidate stale responses', async () => {
  let calls = 0;
  const pool = new GitHubRequests(() => {}, async (_, init) => {
    calls++;
    if (calls === 2) {
      assert.equal(new Headers(init.headers).get('if-none-match'), '"a"');
      return new Response(null, { status: 304 });
    }
    assert.equal(new Headers(init.headers).get('if-none-match'), null);
    return Response.json([calls], { headers: { etag: '"a"', link: 'next' } });
  });
  await pool.request(url, {}, 30000);
  await pool.request(url, {}, 30000);
  assert.equal(calls, 1);
  const validated = await pool.request(url, {});
  assert.equal(validated.headers.get('link'), 'next');
  assert.deepEqual(await validated.json(), [1]);
  await pool.request(url, { method: 'PATCH' });
  assert.deepEqual(await (await pool.request(url, {}, 30000)).json(), [4]);
  pool.clear();
  assert.deepEqual(await (await pool.request(url, {}, 30000)).json(), [5]);
});

test('Opening a PR loads only metadata and repository settings', async () => {
  const calls: string[] = [];
  const result = await details(async path => {
    calls.push(path);
    return Response.json({ head: {}, base: {}, comments: 2, review_comments: 1, changed_files: 53, mergeable: true });
  }, 42);
  assert.deepEqual(calls, ['/pulls/42', '']);
  assert.equal(result.fileCount, 53);
  assert.equal(result.commentCount, 3);
});

test('Simultaneous fetch requests share the operation after the async interval check', async () => {
  let count = 0;
  const git = new GitFetchCoordinator({
    getLocalChanges: async () => ({}),
    fetch: async () => { count++; await wait(5); return false; }
  } as unknown as GitRepository, output);
  const run = () => git.fetch('repo', { minimumIntervalMs: 30000 });
  const results = await Promise.all([run(), run(), run()]);
  assert.equal(count, 1);
  assert.deepEqual(results.map(r => r.status), ['unchanged', 'joined', 'joined']);
  assert.equal((await run()).status, 'skipped');
});

test('Refresh batches keep the broadest scope and skip unrelated work', async () => {
  const calls: string[] = [];
  const coordinator = new RefreshCoordinator({
    clearTransientCaches() {},
    invalidateBlameCache() { calls.push('blame'); },
    refreshBranchTree() { calls.push('branches'); },
    async refreshLocal() { calls.push('local'); },
    async refreshGraph() { calls.push('graph'); },
    output
  }, 1);
  coordinator.requestRefresh('local');
  await wait(15);
  assert.deepEqual(calls.splice(0), ['local']);
  coordinator.requestRefresh('refs');
  coordinator.requestRefresh('local');
  await wait(15);
  assert.deepEqual(calls.splice(0), ['branches', 'graph']);
  coordinator.requestRefresh('git-watcher');
  coordinator.requestRefresh('refs');
  await wait(15);
  assert.deepEqual(calls, ['blame', 'branches', 'graph']);
  coordinator.dispose();
});

test('PR audits receive full available patches and reject obsolete branch pairs', async () => {
  const patch = '+'.repeat(18000);
  const api = async (path: string) => Response.json(path.includes('/files?')
    ? [{ filename: 'sample.ts', patch }] : { head: { sha: 'head' }, base: { sha: 'base' } });
  assert.equal((await pullFiles(api, 2, 'head', 'base')).files[0].patch?.length, 12000);
  assert.equal((await pullFiles(api, 2, 'head', 'base', true)).files[0].patch, patch);
  await assert.rejects(pullFiles(api, 2, 'head', 'changed', true), /Pull request changed/);
});

test('shared Git reads stay alive for a second view and cancel after the last subscriber', async () => {
  const reads = new SharedGitReads<string>(1000);
  const a = new AbortController(), b = new AbortController();
  let calls = 0;
  let stopped = false;
  const load = (signal: AbortSignal) => {
    calls++;
    return new Promise<string>((_, reject) => signal.addEventListener('abort', () => {
      stopped = true;
      reject(signal.reason);
    }));
  };
  const first = reads.get('root', load, a.signal);
  const other = reads.get('root', load, b.signal);
  a.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(stopped, false);
  b.abort();
  await assert.rejects(other, { name: 'AbortError' });
  assert.equal(stopped, true);
  assert.equal(calls, 1);
  assert.equal(await reads.get('root', async () => 'fresh'), 'fresh');
});

test('Git read invalidation isolates late results, failures and different repositories', async () => {
  const reads = new SharedGitReads<string>(1000);
  const old = reads.get('one', async () => 'old');
  reads.clear();
  assert.equal(await reads.get('one', async () => 'new'), 'new');
  await old;
  assert.equal(await reads.get('one', async () => 'unexpected'), 'new');
  await assert.rejects(reads.get('two', async () => { throw new Error('failed'); }));
  assert.equal(await reads.get('two', async () => 'retry'), 'retry');
});

test('writes exclude other operations on the same checkout and release even on failure', async () => {
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  const first = withGitWrite('repo', 'checkout', async () => {
    await withGitWrite('repo', 'stash', async () => 1);
    await paused;
    throw new Error('checkout failed');
  });
  await assert.rejects(withGitWrite('./repo', 'push', async () => 2), /busy with checkout/);
  assert.equal(await withGitWrite('other', 'commit', async () => 3), 3);
  release();
  await assert.rejects(first, /checkout failed/);
  assert.equal(await withGitWrite('repo', 'commit', async () => 4), 4);
  assert.equal(writeCommand(['--literal-pathspecs', 'add']), 'add');
  assert.equal(writeCommand(['--no-optional-locks', 'status']), undefined);
  assert.equal(writeCommand(['worktree', 'list']), undefined);
});

test('bounded analysis cache evicts oldest entries and keeps replacements', () => {
  const cache = new GitCache<number>(10000, 2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('a', 3);
  cache.set('c', 4);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 3);
});

test('temporary GitHub failures retry shared reads only, never mutations or rate limits', async () => {
  let requests = 0;
  const pool = new GitHubRequests(() => {}, async () => {
    requests++;
    return new Response('', { status: requests === 2 ? 200 : 503 });
  });
  const results = await Promise.all([pool.request(url, {}), pool.request(url, {})]);
  assert.ok(results.every(r => r.ok));
  assert.equal(requests, 2);
  assert.equal((await pool.request(url, { method: 'POST' })).status, 503);
  assert.equal(requests, 3);
  const limited = new GitHubRequests(() => {}, async () => {
    requests++;
    return new Response('', { status: 503, headers: { 'retry-after': '60' } });
  });
  await limited.request(url, {});
  assert.equal(requests, 4);
});
