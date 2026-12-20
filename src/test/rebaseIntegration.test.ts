import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test from 'node:test';
import { createRebaseSequenceEditor, preflightRebasePlan, type RebasePlanEntry } from '../infrastructure/git/RebaseSequenceEditor';
import { GitCommandRunner } from '../infrastructure/git/GitCommandRunner';

const execFileAsync = promisify(execFile);
const output = { appendLine: () => undefined };

async function git(repo: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}): Promise<string> {
  const result = await execFileAsync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'RepoFlow Test', GIT_AUTHOR_EMAIL: 'repoflow@example.com', GIT_COMMITTER_NAME: 'RepoFlow Test', GIT_COMMITTER_EMAIL: 'repoflow@example.com', ...extraEnv }
  });
  return result.stdout.trimEnd();
}

async function makeRepo(): Promise<{ root: string; base: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repoflow-rebase-test-'));
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.name', 'RepoFlow Test']);
  await git(root, ['config', 'user.email', 'repoflow@example.com']);
  await fs.writeFile(path.join(root, 'base.txt'), 'base\n');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'base']);
  return { root, base: await git(root, ['rev-parse', 'HEAD']) };
}

async function commitFile(root: string, file: string, content: string, message: string): Promise<string> {
  await fs.writeFile(path.join(root, file), content);
  await git(root, ['add', '--', file]);
  await git(root, ['commit', '-m', message]);
  return git(root, ['rev-parse', 'HEAD']);
}

async function runPlan(root: string, base: string, plan: RebasePlanEntry[]): Promise<void> {
  const editor = await createRebaseSequenceEditor(plan);
  try {
    await git(root, ['-c', 'rebase.autoSquash=false', 'rebase', '-i', ...(plan.some((item) => item.action === 'merge') ? ['--rebase-merges'] : []), base], {
      GIT_SEQUENCE_EDITOR: editor.command,
      GIT_EDITOR: 'true'
    });
  } finally {
    await fs.rm(editor.path, { force: true });
  }
}

test('interactive rebase rewords a commit with a multiline message', async () => {
  const { root, base } = await makeRepo();
  try {
    await git(root, ['checkout', '-b', 'feature']);
    const first = await commitFile(root, 'first.txt', 'first\n', 'first');
    const second = await commitFile(root, 'second.txt', 'second\n', 'old subject');
    await runPlan(root, base, [
      { hash: first, action: 'pick' },
      { hash: second, action: 'reword', message: 'New subject\n\nBody line one\nBody line two' }
    ]);
    assert.equal(await git(root, ['log', '-1', '--format=%B']), 'New subject\n\nBody line one\nBody line two');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('squash, fixup, and drop produce the planned history', async () => {
  const { root, base } = await makeRepo();
  try {
    await git(root, ['checkout', '-b', 'feature']);
    const first = await commitFile(root, 'first.txt', 'first\n', 'first message');
    const second = await commitFile(root, 'second.txt', 'second\n', 'squashed message');
    const third = await commitFile(root, 'third.txt', 'third\n', 'discarded fixup message');
    const fourth = await commitFile(root, 'fourth.txt', 'fourth\n', 'dropped message');
    await runPlan(root, base, [
      { hash: first, action: 'pick' },
      { hash: second, action: 'squash' },
      { hash: third, action: 'fixup' },
      { hash: fourth, action: 'drop' }
    ]);
    assert.equal(await git(root, ['rev-list', '--count', `${base}..HEAD`]), '1');
    assert.equal(await git(root, ['log', '-1', '--format=%B']), 'first message\n\nsquashed message');
    assert.equal(await git(root, ['cat-file', '-e', 'HEAD:fourth.txt']).then(() => true, () => false), false);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('edit pauses for amend and resumes with the amended commit', async () => {
  const { root, base } = await makeRepo();
  try {
    await git(root, ['checkout', '-b', 'feature']);
    const editHash = await commitFile(root, 'edit.txt', 'edit\n', 'before edit');
    await runPlan(root, base, [{ hash: editHash, action: 'edit' }]);
    const rebaseDir = await git(root, ['rev-parse', '--git-path', 'rebase-merge']);
    await fs.access(path.resolve(root, rebaseDir));
    await git(root, ['commit', '--amend', '-m', 'after edit']);
    await git(root, ['rebase', '--continue'], { GIT_EDITOR: 'true' });
    assert.equal(await git(root, ['log', '-1', '--format=%s']), 'after edit');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('merge-preserving plans keep merge topology', async () => {
  const { root, base } = await makeRepo();
  try {
    await git(root, ['checkout', '-b', 'feature']);
    const feature = await commitFile(root, 'feature.txt', 'feature\n', 'feature commit');
    await git(root, ['checkout', '-b', 'side', base]);
    const side = await commitFile(root, 'side.txt', 'side\n', 'side commit');
    await git(root, ['checkout', 'feature']);
    await git(root, ['merge', '--no-ff', 'side', '-m', 'merge side']);
    const mergeHash = await git(root, ['rev-parse', 'HEAD']);
    await runPlan(root, base, [{ hash: feature, action: 'pick' }, { hash: side, action: 'pick' }, { hash: mergeHash, action: 'merge' }]);
    assert.equal(await git(root, ['rev-list', '--count', '--merges', `${base}..HEAD`]), '1');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('preflight detects conflicts in a disposable worktree and leaves the original branch untouched', async () => {
  const { root, base } = await makeRepo();
  try {
    await git(root, ['checkout', '-b', 'feature']);
    await fs.writeFile(path.join(root, 'shared.txt'), 'base\n');
    await git(root, ['add', '.']); await git(root, ['commit', '-m', 'add shared file']);
    const feature = await commitFile(root, 'shared.txt', 'feature\n', 'feature changes shared file');
    await git(root, ['checkout', '-b', 'upstream', base]);
    const onto = await commitFile(root, 'shared.txt', 'upstream\n', 'upstream changes shared file');
    await git(root, ['checkout', 'feature']);
    const originalHead = await git(root, ['rev-parse', 'HEAD']);
    const runner = new GitCommandRunner(output);
    const result = await preflightRebasePlan(root, onto, [{ hash: feature, action: 'pick' }], (cwd, args, options) => runner.run(cwd, args, options), async (cwd, target, plan) => runPlan(cwd, target, plan));
    assert.deepEqual(result.conflicts, ['shared.txt']);
    assert.equal(await git(root, ['rev-parse', 'HEAD']), originalHead);
    assert.equal((await git(root, ['worktree', 'list', '--porcelain'])).split('worktree ').length - 1, 1);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
