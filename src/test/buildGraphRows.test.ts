import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGraphRows, GraphLayout } from '../application/graph/buildGraphRows';
import type { CommitSummary } from '../core/models';

function commit(hash: string, parents: string[]): CommitSummary {
  return {
    hash,
    shortHash: hash.slice(0, 8),
    parentHashes: parents,
    authorName: 'Test',
    authorEmail: 'test@example.com',
    authoredAt: '2026-01-01T00:00:00Z',
    subject: hash,
    refs: [],
    isHead: false,
    isDirtyHead: false
  };
}

test('buildGraphRows keeps first-parent history on same lane', () => {
  const graph = buildGraphRows([
    commit('aaaa1111', ['bbbb2222']),
    commit('bbbb2222', ['cccc3333']),
    commit('cccc3333', [])
  ]);

  assert.equal(graph.rows.length, 3);
  assert.equal(graph.rows[0].lane, 0);
  assert.equal(graph.rows[1].lane, 0);
  assert.equal(graph.rows[2].lane, 0);
});

test('buildGraphRows assigns merge parents to secondary lanes', () => {
  const graph = buildGraphRows([
    commit('aaaa1111', ['bbbb2222', 'dddd4444']),
    commit('bbbb2222', ['cccc3333']),
    commit('dddd4444', ['eeee5555']),
    commit('cccc3333', []),
    commit('eeee5555', [])
  ]);

  assert.equal(graph.rows[0].lane, 0);
  assert.equal(graph.rows[0].connections[0]?.lane, 0);
  assert.equal(graph.rows[0].connections[1]?.lane, 1);
  assert.ok(graph.maxLane >= 1);
});

test('incremental graph reuses lane connections and updates decorations across pages', () => {
  const graph = new GraphLayout();
  const commits = [commit('a', ['b', 'c']), commit('b', ['d']), commit('c', ['d']), commit('d', [])];
  const first = graph.update(commits.slice(0, 2));
  commits[0] = { ...commits[0], isHead: true };
  const next = graph.update(commits);
  assert.equal(first.rows[0].connections, next.rows[0].connections);
  assert.equal(first.rows[0].commit.isHead, false);
  assert.deepEqual(next, buildGraphRows(commits));
  for (const changed of [[commit('a', ['b']), ...commits.slice(1)], commits.slice(1), [commit('new', ['a']), ...commits], []]) {
    assert.deepEqual(graph.update(changed), buildGraphRows(changed));
  }
});

test('new linear commits reuse the visible suffix across a page boundary', () => {
  const layout = new GraphLayout();
  const commits = [commit('a', ['b']), commit('b', ['c', 'd']), commit('c', ['d']), commit('d', [])];
  const first = layout.update(commits.slice(0, 2));
  const latest = [commit('new', ['a']), ...commits];
  const page = layout.update(latest.slice(0, 2));
  assert.equal(page.rows[1].connections, first.rows[0].connections);
  assert.deepEqual(page, buildGraphRows(latest.slice(0, 2)));
  assert.deepEqual(layout.update(latest), buildGraphRows(latest));
  const merge = [commit('merge', ['new', 'd']), ...latest];
  assert.deepEqual(layout.update(merge), buildGraphRows(merge));
});
