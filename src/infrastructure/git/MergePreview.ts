import type { MergePreview } from '../../core/models/MergePreview';
import type { GitCommandRunner } from './GitCommandRunner';

export async function mergeRefs(git: GitCommandRunner, root: string, source: string) {
  if (!/^(?:[a-f0-9]{7,64}|refs\/(?:heads|remotes)\/[^\s~^:?*[\]\\]+)$/.test(source)) throw new Error('Invalid merge source.');
  const resolve = (ref: string) => git.run(root, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']);
  const [head, incoming, target] = await Promise.all([
    resolve('HEAD'), resolve(source), git.run(root, ['branch', '--show-current'])
  ]);
  return { source, head, incoming, target };
}

export async function previewMerge(git: GitCommandRunner, root: string, source: string, cherryPick = false): Promise<MergePreview> {
  const refs = await mergeRefs(git, root, source);
  const { head, incoming } = refs;
  const [counts, dirty] = await Promise.all([
    cherryPick ? git.run(root, ['rev-list', '--parents', '-1', incoming]) : git.run(root, ['rev-list', '--count', '--left-right', head + '...' + incoming]),
    git.run(root, ['--no-optional-locks', 'status', '--porcelain'])
  ]);
  let prefix = '';
  if (cherryPick) {
    const parents = counts.split(' ').slice(1);
    if (parents.length > 1) throw new Error('Merge commits require a mainline parent. Use git cherry-pick -m in the terminal.');
    // Replay only this commit, even if its ancestors are missing on HEAD.
    const parent = parents[0] ?? await git.run(root, ['mktree'], { input: '' });
    prefix = parent + ' -- ';
  }
  const [behind, commits] = cherryPick ? [1, 1] : counts.split(/\s+/).map(Number);
  const base = { ...refs, commits, fastForward: !behind && !!commits, dirty: !!dirty };
  if (!commits) return { ...base, tree: head, conflicted: false, files: [] };
  // --stdin reports clean/conflicted per pair, leaving command failures distinct.
  const raw = await git.run(root, ['merge-tree', '--write-tree', '--stdin', '--name-only', '-z'], {
    input: prefix + head + ' ' + incoming + '\n', trimOutput: false
  });
  const [clean, tree, ...fields] = raw.split('\0');
  if (!['0', '1'].includes(clean) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(tree)) {
    throw new Error('Unable to simulate the merge. Check Git support for merge-tree --write-tree.');
  }
  const conflicts = new Set<string>();
  for (const file of fields) {
    if (!file) break;
    conflicts.add(file);
  }
  const rawNames = await git.run(root, ['diff', '--no-ext-diff', '--no-renames', '--name-status', '-z', head, tree, '--']);
  const names = rawNames.split('\0');
  const changes = new Map<string, string>();
  for (let i = 0; i + 1 < names.length; i += 2) changes.set(names[i + 1], names[i]);
  for (const file of conflicts) if (!changes.has(file)) changes.set(file, 'U');
  const files = [...changes].map(([path, status]) => ({ path, status, conflict: conflicts.has(path) }))
    .sort((a, b) => Number(b.conflict) - Number(a.conflict));
  return { ...base, tree, files, conflicted: clean === '0' };
}

export async function verifyMerge(git: GitCommandRunner, root: string, preview: MergePreview) {
  const current = await mergeRefs(git, root, preview.source);
  if (current.head !== preview.head || current.incoming !== preview.incoming || current.target !== preview.target) {
    throw new Error('The source or target changed. Preview again.');
  }
}
