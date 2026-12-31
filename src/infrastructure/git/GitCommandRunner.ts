import { withGitWrite, writeCommand } from './GitWrites';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const DEFAULT_MAX_BUFFER = 20 * 1024 * 1024;
const MESSAGE_FLAGS = new Set(['-m', '--message', '-F', '--file']);

export interface GitOutputChannel {
  appendLine(value: string): void;
}

export interface GitRunOptions {
  signal?: AbortSignal;
  input?: string;
  logErrors?: boolean;
  logCommand?: boolean;
  trimOutput?: boolean;
  env?: NodeJS.ProcessEnv;
}

function redactUrl(value: string): string {
  return value
    .replaceAll(/\b(https?:\/\/)([^/@\s]+@)/gi, '$1<redacted>@')
    .replaceAll(/([?&](?:access_token|auth|password|pass|token)=)[^&\s]+/gi, '$1<redacted>');
}

function quoteLogArg(value: string): string {
  if (value === '') {
    return '""';
  }

  const escaped = value.replaceAll('"', String.raw`\"`);
  return /\s|"/.test(value) ? `"${escaped}"` : escaped;
}

export function redactGitArgsForLog(args: readonly string[]): string[] {
  const redacted: string[] = [];

  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    const previous = args[index - 1];

    if (previous && MESSAGE_FLAGS.has(previous)) {
      redacted.push('<redacted-message>');
      continue;
    }

    if (arg.startsWith('--message=')) {
      redacted.push('--message=<redacted-message>');
      continue;
    }

    if (arg.startsWith('--file=')) {
      redacted.push('--file=<redacted-message-file>');
      continue;
    }

    redacted.push(redactUrl(arg));
  }

  return redacted;
}

export function formatGitCommandForLog(repoRoot: string, args: readonly string[]): string {
  return ['git', '-C', repoRoot, ...redactGitArgsForLog(args)]
    .map(quoteLogArg)
    .join(' ');
}

export class GitCommandRunner {
  public constructor(
    private readonly output: GitOutputChannel,
    private readonly executable = 'git'
  ) { }

  public async run(repoRoot: string, args: string[], options?: GitRunOptions): Promise<string> {
    const operation = writeCommand(args);
    const run = () => this.execute(repoRoot, args, options);
    return operation ? withGitWrite(repoRoot, operation, run) : run();
  }

  private async execute(repoRoot: string, args: string[], options?: GitRunOptions): Promise<string> {
    if (options?.logCommand !== false) {
      this.output.appendLine(formatGitCommandForLog(repoRoot, args));
    }

    const started = performance.now();
    try {
      const task = execFileAsync(this.executable, ['-C', repoRoot, ...args], {
        encoding: 'utf8',
        signal: options?.signal,
        windowsHide: true,
        maxBuffer: DEFAULT_MAX_BUFFER,
        env: options?.env ? { ...process.env, ...options.env } : process.env
      });

      if (options?.input !== undefined) {
        // A rejected pathspec can make Git exit before consuming stdin.
        task.child.stdin?.on('error', () => task.child.kill());
        task.child.stdin?.end(options.input);
      }
      const result = await task;
      return options?.trimOutput === false ? result.stdout : result.stdout.trimEnd();
    } catch (error) {
      options?.signal?.throwIfAborted();
      const message = error instanceof Error ? error.message : String(error);
      if (options?.logErrors !== false) {
        this.output.appendLine(`[error] ${message}`);
      }
      throw new Error(message);
    } finally {
      const elapsed = Math.round(performance.now() - started);
      if (elapsed >= 1000 && !options?.signal?.aborted) {
        const operation = args[0] === '--no-optional-locks' ? args[1] : args[0];
        const name = /^[a-z][a-z-]*$/.test(operation) ? operation : 'command';
        this.output.appendLine('[slow git] ' + name + ' took ' + elapsed + ' ms');
      }
    }
  }
}

export async function fetchChanged(runner: GitCommandRunner, repoRoot: string, options?: { quiet?: boolean }): Promise<boolean> {
  const refs = () => runner.run(repoRoot, ['for-each-ref', '--format=%(refname) %(objectname) %(symref)'],
    { logCommand: false }).catch(() => undefined);
  const before = await refs();
  const args = ['fetch', '--all', '--prune'];
  if (options?.quiet) args.push('--quiet');
  await runner.run(repoRoot, args, { logCommand: !options?.quiet });
  return before === undefined || before !== await refs();
}
