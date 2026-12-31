import { readFile } from 'node:fs/promises';
import type { GitCommandRunner } from './GitCommandRunner';
import { withGitWrite } from './GitWrites';
import { assertCommitHash, assertSafeRelativeGitPath } from '../../shared/gitInputValidation';

export async function bisectState(git: GitCommandRunner, root: string) {
  const [head, branch, logPath] = await Promise.all([
    git.run(root, ['rev-parse', '--verify', 'HEAD']),
    git.run(root, ['branch', '--show-current']),
    git.run(root, ['rev-parse', '--path-format=absolute', '--git-path', 'BISECT_LOG'])
  ]);
  const log = await readFile(logPath, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return '';
  });
  const result = /^# first bad commit: \[([a-f0-9]+)\]/m.exec(log)?.[1];
  return { head, branch, log, result };
}

export async function bisectStep(git: GitCommandRunner, root: string, before: Awaited<ReturnType<typeof bisectState>>,
  action: 'start' | 'good' | 'bad' | 'skip' | 'reset', good?: string) {
  return withGitWrite(root, 'bisect', async () => {
    const current = await bisectState(git, root);
    if (before.head !== current.head || before.log !== current.log || before.branch !== current.branch ||
        Boolean(current.log) === (action === 'start')) throw new Error('Bisect session changed. Open Git Bisect again.');
    if (await git.run(root, ['status', '--porcelain'])) throw new Error('Commit or stash changes before switching revisions.');
    const args = ['bisect', action];
    if (action === 'start') {
      const hash = assertCommitHash(good ?? '');
      if (hash === current.head || await git.run(root, ['merge-base', hash, current.head]) !== hash) {
        throw new Error('Select an earlier known good ancestor of HEAD.');
      }
      args.push(current.head, hash, '--');
    }
    return git.run(root, args, { env: { LC_ALL: 'C' } });
  });
}

export async function submoduleList(git: GitCommandRunner, root: string) {
  const output = await git.run(root, ['submodule', 'status'], { trimOutput: false });
  return output.split(/\r?\n/).filter(Boolean).map(line => {
    const match = /^([ +U-])([a-f0-9]+) (.+)$/.exec(line);
    if (!match) throw new Error('Unexpected submodule status. Check .gitmodules.');
    const [, flag, hash, name] = match;
    const path = assertSafeRelativeGitPath(flag === '-' || flag === 'U' ? name : name.replace(/ \([^ ]*\)$/, ''));
    return { path, hash, flag, status: ({ '-': 'Not initialized', '+': 'Revision differs', U: 'Conflict', ' ': 'At recorded commit' } as Record<string, string>)[flag] };
  });
}

export async function updateModule(git: GitCommandRunner, root: string,
  item: Awaited<ReturnType<typeof submoduleList>>[number], sync: boolean) {
  await withGitWrite(root, 'submodule', async () => {
    const current = (await submoduleList(git, root)).find(row => row.path === item.path);
    if (!current || current.flag === 'U' || current.flag !== item.flag || current.hash !== item.hash) {
      throw new Error('Submodule changed or conflicted. Check the repository and retry.');
    }
    const args = sync ? ['sync'] : ['update', '--init', '--checkout'];
    await git.run(root, ['submodule', ...args, '--', item.path], { env: { GIT_LITERAL_PATHSPECS: '1' } });
  });
}
