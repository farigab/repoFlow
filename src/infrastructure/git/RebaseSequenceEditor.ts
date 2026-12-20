import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { GitRunOptions } from './GitCommandRunner';

export type RebasePlanAction = 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge';
export interface RebasePlanEntry { hash: string; action: RebasePlanAction; message?: string; }
export type GitCommand = (repoRoot: string, args: string[], options?: GitRunOptions) => Promise<string>;

export async function createRebaseSequenceEditor(plan: RebasePlanEntry[]): Promise<{ path: string; command: string }> {
  const editorPath = path.join(os.tmpdir(), `repoflow-sequence-editor-${Date.now()}-${Math.random().toString(36).slice(2)}.cjs`);
  const planBase64 = Buffer.from(JSON.stringify(plan), 'utf8').toString('base64');
  const source = [
    "const fs = require('node:fs');",
    "const plan = JSON.parse(Buffer.from(process.argv[2], 'base64').toString('utf8'));",
    "const todoPath = process.argv[3];",
    "const lines = fs.readFileSync(todoPath, 'utf8').split(/\\r?\\n/);",
    "const picks = lines.map((line) => [line.match(/^\\s*pick\\s+([0-9a-f]+)/i)?.[1], line]).filter(([hash]) => hash);",
    "const quote = (value) => \"'\" + value.replace(/'/g, \"'\\\\''\") + \"'\";",
    "const applyAction = (line, action, message) => { if (action === 'reword') { const code = \"const cp=require('node:child_process');const m=Buffer.from(process.argv[1],'base64').toString('utf8');cp.execFileSync('git',['commit','--amend','-m',m],{stdio:'inherit'});\"; return [line.replace(/^\\s*pick\\b/, 'pick'), 'exec ' + quote(process.execPath) + ' -e ' + quote(code) + ' ' + Buffer.from(message.trim(), 'utf8').toString('base64')]; } return [line.replace(/^\\s*pick\\b/, action)]; };",
    "const ordered = plan.some(({ action }) => action === 'merge') ? lines.flatMap((line) => { const match = line.match(/^\\s*pick\\s+([0-9a-f]+)/i); if (!match) return [line]; const item = plan.find(({ hash }) => hash.startsWith(match[1])); if (!item) throw new Error('Commit missing from rebase todo: ' + match[1]); return applyAction(line, item.action, item.message); }) : plan.flatMap(({ hash, action, message }) => { const line = picks.find(([shortHash]) => hash.startsWith(shortHash))?.[1]; if (!line) throw new Error('Commit missing from rebase todo: ' + hash); return applyAction(line, action, message); });",
    "fs.writeFileSync(todoPath, ordered.join('\\n') + '\\n');"
  ].join('\n');
  await fs.writeFile(editorPath, source, 'utf8');
  return { path: editorPath, command: `"${process.execPath}" "${editorPath}" ${planBase64}` };
}

export async function preflightRebasePlan(
  repoRoot: string,
  onto: string,
  plan: RebasePlanEntry[],
  runGit: GitCommand,
  runPlan: (root: string, baseRef: string, items: RebasePlanEntry[]) => Promise<void>
): Promise<{ conflicts: string[] }> {
  const worktreePath = path.join(os.tmpdir(), `repoflow-rebase-check-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await runGit(repoRoot, ['worktree', 'add', '--detach', worktreePath, 'HEAD']);
  const unmergedPaths = async () => (await runGit(worktreePath, ['diff', '--name-only', '--diff-filter=U', '-z'], { logErrors: false }).catch(() => '')).split('\0').filter(Boolean);
  try {
    try {
      await runPlan(worktreePath, onto, plan);
    } catch (error) {
      const conflicts = await unmergedPaths();
      if (conflicts.length > 0) return { conflicts };
      throw error;
    }
    // Edit intentionally pauses. Continue in this disposable worktree to check
    // later commits too, until the replay finishes or reaches a conflict.
    for (let attempt = 0; attempt <= plan.length; attempt += 1) {
      const rebaseDir = (await runGit(worktreePath, ['rev-parse', '--git-path', 'rebase-merge'], { logErrors: false })).trim();
      try { await fs.access(path.isAbsolute(rebaseDir) ? rebaseDir : path.join(worktreePath, rebaseDir)); }
      catch { break; }
      try {
        await runGit(worktreePath, ['rebase', '--continue'], { env: { GIT_EDITOR: 'true' } });
      } catch (error) {
        const conflicts = await unmergedPaths();
        if (conflicts.length > 0) return { conflicts };
        throw error;
      }
    }
    return { conflicts: [] };
  } finally {
    await runGit(worktreePath, ['rebase', '--abort'], { logErrors: false }).catch(() => undefined);
    await runGit(repoRoot, ['worktree', 'remove', '--force', worktreePath], { logErrors: false }).catch(() => undefined);
    await fs.rm(worktreePath, { recursive: true, force: true });
    await runGit(repoRoot, ['worktree', 'prune'], { logErrors: false }).catch(() => undefined);
  }
}
