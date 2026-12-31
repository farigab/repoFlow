import assert from 'node:assert/strict';
import test from 'node:test';
import { loadStats } from '../presentation/webview/PullData';

const files = (states: string[], more: boolean) => ({
  nodes: states.map(viewerViewedState => ({ viewerViewedState })),
  totalCount: 103,
  pageInfo: { hasNextPage: more, endCursor: more ? 'cursor' : null }
});

const firstPage = () => Response.json({ data: { nodes: [null, {
  number: 12, id: 'pr12', comments: { totalCount: 4 },
  commits: { nodes: [] }, latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }] },
  files: files(Array(100).fill('VIEWED'), true)
}] } });

test('PR list counts viewed files across pages and ignores dismissed files', async t => {
  const signal = new AbortController().signal;
  const mock = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.signal, signal);
    const { variables } = JSON.parse(String(init.body));
    if (variables.ids) return firstPage();
    assert.deepEqual(variables, { id: 'pr12', after: 'cursor' });
    return Response.json({ data: { node: { files: files(['VIEWED', 'DISMISSED', 'UNVIEWED'], false) } } });
  });
  const stats = await loadStats(['missing', 'pr12'], 'test', signal);
  assert.equal(mock.mock.callCount(), 2);
  assert.deepEqual(stats[12], { viewed: 101, total: 103, checks: 'NONE', comments: 4, approvals: 1 });
});

test('PR list does not show partial review progress when a page is unavailable', async t => {
  let first = true;
  t.mock.method(globalThis, 'fetch', async () => {
    if (!first) return Response.json({ data: { node: null } });
    first = false;
    return firstPage();
  });
  const stats = await loadStats(['pr12'], 'test', new AbortController().signal);
  assert.equal(stats[12]?.viewed, undefined);
  assert.equal(stats[12]?.comments, 4);
});
