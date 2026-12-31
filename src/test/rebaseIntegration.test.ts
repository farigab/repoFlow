import { focusedLogArgs } from '../infrastructure/git/FocusedHistory';
import { bisectState, bisectStep, submoduleList, updateModule } from '../infrastructure/git/RepositoryTools';
import { appendIgnore, ignoreChoices, readIgnore } from '../infrastructure/git/IgnoreRules';
import { previewMerge, verifyMerge } from '../infrastructure/git/MergePreview';
import { parseBlameOutput } from '../infrastructure/git/GitParsers';
import { monitorHead } from '../infrastructure/watchers/HeadMonitor';
import { withGitWrite } from '../infrastructure/git/GitWrites';
import { protectedBranch, sensitiveFiles, diffTotals } from '../infrastructure/git/WorkflowSafety';
import { fileRevisions } from '../infrastructure/git/FileRevisions';
import { cleanupCandidates } from '../infrastructure/git/BranchCleanup';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test from 'node:test';
import { createRebaseSequenceEditor, preflightRebasePlan, type RebasePlanEntry } from '../infrastructure/git/RebaseSequenceEditor';
import { fetchChanged, GitCommandRunner } from '../infrastructure/git/GitCommandRunner';
import { validateRebasePlan } from '../core/RebasePlanValidation';

const execFileAsync = promisify(execFile);
const output = { appendLine: () => undefined };

async function git(repo: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}): Promise<string> {
  const result = await execFileAsync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'Git Graph Explorer Test', GIT_AUTHOR_EMAIL: 'repoflow@example.com', GIT_COMMITTER_NAME: 'Git Graph Explorer Test', GIT_COMMITTER_EMAIL: 'repoflow@example.com', ...extraEnv }
  });
  return result.stdout.trimEnd();
}

async function makeRepo(): Promise<{ root: string; base: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repoflow-rebase-test-'));
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.name', 'Git Graph Explorer Test']);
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

async function runPlan(root: string, base: string, plan: RebasePlanEntry[], progressPath?: string): Promise<void> {
  const editor = await createRebaseSequenceEditor(plan, progressPath);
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
    assert.equal(result.conflictCommit?.hash, feature);
    assert.equal(await git(root, ['rev-parse', 'HEAD']), originalHead);
    assert.equal((await git(root, ['worktree', 'list', '--porcelain'])).split('worktree ').length - 1, 1);
    assert.equal(await git(root, ['for-each-ref', '--format=%(refname)', 'refs/repoflow/rebase-backups']), '');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('preflight continues past Edit and identifies the later conflicting commit', async () => {
  const { root, base: initialBase } = await makeRepo();
  let base = initialBase;
  try {
    await fs.writeFile(path.join(root, 'shared.txt'), 'base\n'); await git(root, ['add', '.']); await git(root, ['commit', '-m', 'add shared file']);
    base = await git(root, ['rev-parse', 'HEAD']);
    await git(root, ['checkout', '-b', 'feature']);
    const edit = await commitFile(root, 'edit.txt', 'edit\n', 'editable commit');
    const conflict = await commitFile(root, 'shared.txt', 'feature\n', 'conflicting commit');
    await git(root, ['checkout', '-b', 'upstream', base]);
    const onto = await commitFile(root, 'shared.txt', 'upstream\n', 'upstream change');
    await git(root, ['checkout', 'feature']);
    const runner = new GitCommandRunner(output);
    const result = await preflightRebasePlan(root, onto, [
      { hash: edit, action: 'edit' },
      { hash: conflict, action: 'pick' }
    ], (cwd, args, options) => runner.run(cwd, args, options), async (cwd, target, plan) => runPlan(cwd, target, plan));
    assert.deepEqual(result.conflicts, ['shared.txt']);
    assert.equal(result.conflictCommit?.subject, 'conflicting commit');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('sequence editor reports commit replay progress', async () => {
  const { root, base } = await makeRepo();
  const progressPath = path.join(root, 'progress.txt');
  try {
    await git(root, ['checkout', '-b', 'feature']);
    const first = await commitFile(root, 'one.txt', 'one\n', 'first');
    const second = await commitFile(root, 'two.txt', 'two\n', 'second');
    await runPlan(root, base, [{ hash: first, action: 'pick' }, { hash: second, action: 'pick' }], progressPath);
    assert.equal(await fs.readFile(progressPath, 'utf8'), `2/2 ${second.slice(0, 7)}`);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('history restoration keeps both sides so the user can switch back', async () => {
  const { root } = await makeRepo();
  try {
    await git(root, ['checkout', '-b', 'feature']);
    const original = await commitFile(root, 'one.txt', 'one\n', 'original history');
    const backupRef = `refs/repoflow/rebase-backups/${Date.now()}-${original.slice(0, 8)}`;
    await git(root, ['update-ref', backupRef, 'HEAD']);
    const backupStatus = await git(root, ['for-each-ref', '--count=1', '--sort=-refname', '--format=%(refname)%1f%(subject)', 'refs/repoflow/rebase-backups']);
    assert.deepEqual(backupStatus.split('\x1f'), [backupRef, 'original history']);
    const rewritten = await commitFile(root, 'two.txt', 'two\n', 'rewritten history');
    const rewrittenRef = `refs/repoflow/rebase-backups/${Date.now()}-${rewritten.slice(0, 8)}`;
    await git(root, ['update-ref', rewrittenRef, 'HEAD']);
    await git(root, ['reset', '--hard', backupRef]);
    assert.equal(await git(root, ['rev-parse', 'HEAD']), original);
    assert.equal(await git(root, ['show-ref', '--verify', '--quiet', backupRef]).then(() => true, () => false), true);
    assert.equal(await git(root, ['show-ref', '--verify', '--quiet', rewrittenRef]).then(() => true, () => false), true);
    await git(root, ['reset', '--hard', rewrittenRef]);
    assert.equal(await git(root, ['rev-parse', 'HEAD']), rewritten);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('rebase plan validation rejects empty results, stale plans, duplicate commits, and accidental merge flattening', () => {
  const commits = [
    { hash: 'a'.repeat(40), parentHashes: ['0'.repeat(40)] },
    { hash: 'b'.repeat(40), parentHashes: ['a'.repeat(40)] },
    { hash: 'c'.repeat(40), parentHashes: ['b'.repeat(40), 'd'.repeat(40)] }
  ];
  assert.equal(validateRebasePlan([
    { hash: commits[0].hash, action: 'pick' },
    { hash: commits[1].hash, action: 'pick' },
    { hash: commits[2].hash, action: 'merge' }
  ], commits), undefined);
  assert.match(validateRebasePlan(commits.map((commit) => ({ hash: commit.hash, action: 'drop' as const })), commits) ?? '', /Keep at least one/);
  assert.match(validateRebasePlan([{ hash: commits[0].hash, action: 'pick' }], commits) ?? '', /no longer matches/);
  assert.match(validateRebasePlan([
    { hash: commits[0].hash, action: 'pick' },
    { hash: commits[1].hash, action: 'pick' },
    { hash: commits[1].hash, action: 'pick' }
  ], commits) ?? '', /more than once/);
  assert.match(validateRebasePlan([
    { hash: commits[0].hash, action: 'pick' },
    { hash: commits[1].hash, action: 'squash' },
    { hash: commits[2].hash, action: 'merge' }
  ], commits) ?? '', /cannot be combined/);
  assert.match(validateRebasePlan([
    { hash: commits[0].hash, action: 'pick' },
    { hash: commits[1].hash, action: 'pick' },
    { hash: commits[2].hash, action: 'pick' }
  ], commits) ?? '', /must be preserved/);
});

test('Fetch detects new and pruned remote branches but ignores unchanged refs', async () => {
  const { root } = await makeRepo();
  const clone = await fs.mkdtemp(path.join(os.tmpdir(), 'repoflow-fetch-test-'));
  try {
    await git(clone, ['clone', root, '.']);
    const fetch = () => fetchChanged(new GitCommandRunner(output), clone, { quiet: true });
    assert.equal(await fetch(), false);
    await git(root, ['branch', 'extra']);
    assert.equal(await fetch(), true);
    assert.equal(await fetch(), false);
    await git(root, ['branch', '-d', 'extra']);
    assert.equal(await fetch(), true);
  } finally {
    await fs.rm(clone, { recursive: true, force: true });
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('Branch Cleanup excludes protected and checked-out branches and distinguishes unmerged work', async t => {
  const { root } = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await git(root, ['branch', 'feature/done']);
  await git(root, ['branch', 'develop']);
  await git(root, ['checkout', '-b', 'feature/open']);
  await commitFile(root, 'more.txt', 'more', 'pending changes');
  await git(root, ['checkout', '-b', 'current', 'main']);
  const list = await cleanupCandidates((...args) => git(root, args));
  assert.deepEqual(list.map(row => [row.label, row.safe]), [['feature/done', true], ['feature/open', false]]);
  assert.match(list[1].description, /No upstream/);
});

test('File history follows a rename and resolves earlier blob names', async t => {
  const { root, base } = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await git(root, ['mv', 'base.txt', 'renamed file.txt']);
  await git(root, ['commit', '-m', 'rename']);
  await commitFile(root, 'renamed file.txt', 'new content\n', 'edit');
  const history = fileRevisions(await git(root, ['log', '--follow', '--name-status', '-z', '--format=%x00%H%x09%as%x09%s', '--', 'renamed file.txt']), 'renamed file.txt');
  assert.deepEqual(history.map(row => row.file), ['renamed file.txt', 'renamed file.txt', 'base.txt']);
  assert.equal(history[2].hash, base);
  assert.equal(await git(root, ['show', history[2].hash + ':' + history[2].file]), 'base');
  assert.match(await git(root, ['log', '--no-patch', '--format=%H', '-L', '1,1:renamed file.txt']), /[a-f0-9]{40}/);
});

test('Tag and recent branch operations keep changes local until explicit publication', async t => {
  const { root, base } = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await git(root, ['tag', '-a', '-m', 'release', '--', 'test-tag', 'HEAD']);
  assert.equal(await git(root, ['rev-parse', 'refs/tags/test-tag^{commit}']), base);
  await git(root, ['tag', '-d', '--', 'test-tag']);
  await git(root, ['branch', 'feature/recent']);
  await git(root, ['switch', '--no-guess', '--', 'feature/recent']);
  assert.equal(await git(root, ['branch', '--show-current']), 'feature/recent');
});

test('protected names, directory prefixes and sensitive staged paths', () => {
  assert.equal(protectedBranch('release/1', ['main', 'release/*']), true);
  assert.equal(protectedBranch('releases/1', ['release/*']), false);
  assert.equal(protectedBranch('main', ['main']), true);
  assert.equal(protectedBranch('develop', []), false);
  assert.deepEqual(sensitiveFiles(['.env.example', 'test/.env', '.env.local', 'src/main.ts', 'server.PEM', 'user/id_rsa']),
    ['test/.env', '.env.local', 'server.PEM', 'user/id_rsa']);
  assert.deepEqual(diffTotals('3\t2\ta\n-\t-\tb\n1\t0\tc'), { added: 4, removed: 2, binaries: 1 });
});

test('batch staging uses literal NUL-delimited paths, including spaces and brackets', async () => {
  const { root } = await makeRepo();
  try {
    const runner = new GitCommandRunner(output);
    for (const file of ['a b.txt', '[1].txt', '1.txt']) await fs.writeFile(path.join(root, file), 'content');
    const options = { input: 'a b.txt\0[1].txt\0' };
    const args = ['--pathspec-from-file=-', '--pathspec-file-nul'];
    await runner.run(root, ['--literal-pathspecs', 'add', ...args], options);
    assert.deepEqual((await git(root, ['diff', '--cached', '--name-only'])).split('\n').sort(), ['[1].txt', 'a b.txt']);
    await runner.run(root, ['--literal-pathspecs', 'restore', '--staged', ...args], options);
    assert.equal(await git(root, ['diff', '--cached', '--name-only']), '');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('quick switch target and multi-pick preserve parent-before-child order', async () => {
  const { root } = await makeRepo();
  try {
    await git(root, ['switch', '-c', 'feature/test']);
    const a = await commitFile(root, 'one.txt', 'one', 'one');
    const b = await commitFile(root, 'one.txt', 'two', 'two');
    await git(root, ['switch', 'main']);
    assert.equal(await git(root, ['rev-parse', '--abbrev-ref', '@{-1}']), 'feature/test');
    const commits = (await git(root, ['log', '--branches', '--remotes', '--not', 'HEAD', '--no-merges', '--topo-order', '-500', '--format=%H'])).split('\n').reverse();
    assert.deepEqual(commits, [a, b]);
    await git(root, ['cherry-pick', ...commits]);
    assert.equal(await fs.readFile(path.join(root, 'one.txt'), 'utf8'), 'two');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('actual Git writes block concurrent staging while reads remain available', async () => {
  const { root, base } = await makeRepo();
  try {
    const runner = new GitCommandRunner(output);
    const add = async () => runner.run(root, ['add', '--', 'base.txt']);
    let finish!: () => void;
    const operation = withGitWrite(root, 'rebase', () => new Promise<void>(done => { finish = done; }));
    await assert.rejects(add(), /busy with rebase/);
    assert.equal(await runner.run(root, ['rev-parse', 'HEAD']), base);
    finish();
    await operation;
    await add();
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('external branch switches at the same commit are detected once in main and linked worktrees', async () => {
  const { root } = await makeRepo();
  const linked = path.join(root, 'linked');
  try {
    await git(root, ['worktree', 'add', '-b', 'linked', linked]);
    for (const [index, checkout] of [root, linked].entries()) {
      let changes = 0;
      const watcher = await monitorHead(checkout, () => changes++);
      try {
        await git(checkout, ['switch', '-c', 'alternate-' + index]);
        for (let i = 0; i < 60 && !changes; i++) await new Promise(done => setTimeout(done, 50));
        assert.equal(changes, 1, 'HEAD watcher should detect the switch without focus events');
        await watcher.check();
        assert.equal(changes, 1);
        watcher.dispose();
        await git(checkout, ['switch', '-']);
        await watcher.check();
        assert.equal(changes, 1);
      } finally { watcher.dispose(); }
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('windowed blame keeps absolute line numbers across the 512-line boundary', async () => {
  const { root } = await makeRepo();
  try {
    const hash = await commitFile(root, 'rows.txt', Array.from({ length: 630 }, (_, i) => 'Line ' + i).join('\n'), 'large file');
    const entries = parseBlameOutput(await git(root, ['blame', '-L', '513,+512', '--follow', '--root', '--porcelain', '--', 'rows.txt']));
    assert.equal(entries.length, 118);
    assert.equal(entries[0].lineNumber, 513);
    assert.equal(entries.at(-1)?.lineNumber, 630);
    assert.equal(entries[0].commitHash, hash);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('ignore patterns target literal paths, folders and extensions without removing tracked files', async () => {
  const { root } = await makeRepo();
  try {
    const ignore = path.join(root, '.gitignore');
    await fs.writeFile(ignore, '# Keep this\r\n*.tmp');
    const choices = ignoreChoices('my folder/[debug].log', false);
    const add = async (pattern: string) => appendIgnore(root, pattern, await readIgnore(root));
    assert.equal(await add(choices[0].description), true);
    assert.equal(await add(choices[0].description), false);
    assert.equal(await readIgnore(root), '# Keep this\r\n*.tmp\r\n' + choices[0].description + '\r\n');
    const check = (file: string) => git(root, ['check-ignore', '--', file]);
    await check('my folder/[debug].log');
    await assert.rejects(check('my folder/d.log'));
    await add(choices[1].description);
    await check('my folder/sub/test.ts');
    await add(choices[2].description);
    await check('other/name.log');
    await add(ignoreChoices('base.txt', false)[0].description);
    assert.equal(await git(root, ['ls-files', 'base.txt']), 'base.txt');
    assert.throws(() => ignoreChoices('../outside', true));
    await assert.rejects(appendIgnore(root, '*.env', 'old contents'), /changed/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('merge preview shows actual changes without touching HEAD, staging or working files', async () => {
  const { root, base } = await makeRepo();
  const runner = new GitCommandRunner(output);
  try {
    await git(root, ['switch', '-c', 'feature/test']);
    const incoming = await commitFile(root, 'new file.txt', 'added', 'add');
    await git(root, ['switch', 'main']);
    const first = await previewMerge(runner, root, 'refs/heads/feature/test');
    assert.equal(first.fastForward, true);
    assert.equal(first.conflicted, false);
    assert.equal(first.commits, 1);
    assert.deepEqual(first.files, [{ path: 'new file.txt', status: 'A', conflict: false }]);
    assert.equal(await git(root, ['rev-parse', 'HEAD']), base);
    assert.equal((await previewMerge(runner, root, base)).commits, 0);
    await git(root, ['switch', '-c', 'same-head']);
    await assert.rejects(verifyMerge(runner, root, first), /changed/);
    await commitFile(root, 'other.txt', 'other', 'diverge');
    await fs.writeFile(path.join(root, 'base.txt'), 'staged');
    await git(root, ['add', 'base.txt']);
    await fs.appendFile(path.join(root, 'base.txt'), ' and modified');
    const before = await git(root, ['status', '--porcelain']);
    const next = await previewMerge(runner, root, incoming);
    assert.equal(next.fastForward, false);
    assert.equal(next.dirty, true);
    assert.deepEqual(next.files, first.files);
    assert.equal(await git(root, ['status', '--porcelain']), before);
    assert.equal(await git(root, ['show', ':base.txt']), 'staged');
    assert.equal(await fs.readFile(path.join(root, 'base.txt'), 'utf8'), 'staged and modified');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('merge preview lists conflicts, preserves clean status and rejects a moved source', async () => {
  const { root, base } = await makeRepo();
  const runner = new GitCommandRunner(output);
  try {
    await git(root, ['switch', '-c', 'other']);
    await commitFile(root, 'base.txt', 'theirs\n', 'other');
    await git(root, ['switch', 'main']);
    await commitFile(root, 'base.txt', 'ours\n', 'main');
    const preview = await previewMerge(runner, root, 'refs/heads/other');
    assert.equal(preview.conflicted, true);
    assert.equal(preview.files[0].path, 'base.txt');
    assert.equal(preview.files[0].conflict, true);
    assert.equal(await git(root, ['status', '--porcelain']), '');
    await verifyMerge(runner, root, preview);
    await git(root, ['branch', '-f', 'other', base]);
    await assert.rejects(verifyMerge(runner, root, preview), /changed/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('cherry-pick simulates just one patch, detects conflicts and leaves HEAD unchanged', async t => {
  const { root, base } = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const runner = new GitCommandRunner(output);
  await commitFile(root, 'other', 'unrelated', 'other');
  const pick = await commitFile(root, 'base.txt', 'selected', 'patch');
  await git(root, ['switch', '-c', 'target', base]);
  const plan = await previewMerge(runner, root, pick, true);
  assert.deepEqual(plan.files.map(f => f.path), ['base.txt']);
  assert.equal(plan.conflicted, false);
  assert.equal(await git(root, ['rev-parse', 'HEAD']), base);
  await commitFile(root, 'base.txt', 'different', 'conflict');
  await assert.rejects(verifyMerge(runner, root, plan));
  assert.equal((await previewMerge(runner, root, pick, true)).conflicted, true);
  assert.equal(await git(root, ['status', '--porcelain']), '');
});

test('bisect identifies the first bad commit and restores the checkout', async t => {
  const { root, base } = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const runner = new GitCommandRunner(output);
  const bad = await commitFile(root, 'bug', 'bad', 'regression');
  const tip = await commitFile(root, 'later', 'later', 'later');
  const start = await bisectState(runner, root);
  await bisectStep(runner, root, start, 'start', base);
  await assert.rejects(bisectStep(runner, root, start, 'start', base));
  const step = await bisectState(runner, root);
  assert.equal(step.head, bad);
  await bisectStep(runner, root, step, 'bad');
  const done = await bisectState(runner, root);
  assert.equal(done.result, bad);
  await bisectStep(runner, root, done, 'reset');
  assert.deepEqual(await bisectState(runner, root), { ...start, head: tip });
});

test('submodule manager handles paths with spaces and syncs a selected module', async t => {
  const { root } = await makeRepo();
  const child = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  t.after(() => fs.rm(child.root, { recursive: true, force: true }));
  const runner = new GitCommandRunner(output);
  assert.deepEqual(await submoduleList(runner, root), []);
  await git(root, ['-c', 'protocol.file.allow=always', 'submodule', 'add', child.root, 'lib one']);
  const [row] = await submoduleList(runner, root);
  assert.equal(row.path, 'lib one');
  assert.equal(row.hash, child.base);
  await updateModule(runner, root, row, true);
  await updateModule(runner, root, row, false);
});

test('Focus Mode walks the first parent of a different branch without checkout', async t => {
  const { root, base } = await makeRepo();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await git(root, ['switch', '-c', 'feature']);
  const feature = await commitFile(root, 'other', 'topic', 'topic');
  await git(root, ['switch', 'main']);
  const main = await commitFile(root, 'main', 'main', 'main');
  await git(root, ['merge', '--no-ff', 'feature', '-m', 'merge']);
  const merge = await git(root, ['rev-parse', 'HEAD']);
  await git(root, ['switch', 'feature']);
  const history = await git(root, focusedLogArgs(['log', '--format=%H'], merge));
  assert.deepEqual(history.split(/\r?\n/), [merge, main, base]);
  assert.equal(await git(root, ['rev-parse', 'HEAD']), feature);
});
