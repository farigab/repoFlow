import { AsyncLocalStorage } from 'node:async_hooks';
import { resolve } from 'node:path';

const owners = new Map<string, { operation: string }>();
const scope = new AsyncLocalStorage<{ operation: string }>();

// Multi-step operations own the checkout across awaits. Calls made by that
// operation may re-enter, but independent user actions must not queue stale work.
export async function withGitWrite<T>(root: string, operation: string, work: () => Promise<T>): Promise<T> {
  const path = resolve(root);
  const key = process.platform === 'win32' ? path.toLowerCase() : path;
  const owner = owners.get(key);
  if (owner) {
    if (owner === scope.getStore()) return work();
    throw new Error('Git is busy with ' + owner.operation + ' in this repository. Wait for it to finish and try again.');
  }
  const token = { operation };
  owners.set(key, token);
  try { return await scope.run(token, work); }
  finally { owners.delete(key); }
}

export function exclusiveWrite<T, A extends unknown[], R>(
  method: (this: T, root: string, ...args: A) => Promise<R>,
  context: ClassMethodDecoratorContext
) {
  return function (this: T, root: string, ...args: A) {
    return withGitWrite(root, String(context.name), () => method.call(this, root, ...args));
  };
}

export function writeCommand(args: string[]): string | undefined {
  let i = 0;
  while (args[i] === '--literal-pathspecs' || args[i] === '--no-optional-locks' || args[i] === '-c') i += args[i] === '-c' ? 2 : 1;
  const command = args[i];
  const option = args[i + 1];
  if (command === 'branch' && ['--show-current', '--list', '--merged'].includes(option)) return;
  if (command === 'stash' && ['list', 'show'].includes(option)) return;
  if (command === 'worktree' && option === 'list') return;
  if (command === 'config' && (option?.startsWith('--get') || option === '--list')) return;
  if (command === 'remote' && (!option || option === '-v' || option === 'get-url')) return;
  if (command === 'tag' && (!option || option === '--list' || option === '-l')) return;
  if (['add', 'apply', 'bisect', 'branch', 'checkout', 'cherry-pick', 'clean', 'commit', 'config', 'fetch', 'merge',
    'mv', 'pull', 'push', 'rebase', 'remote', 'reset', 'restore', 'revert', 'rm', 'stash', 'switch', 'tag', 'update-ref', 'worktree'].includes(command)) return command;
}
