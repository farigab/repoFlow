import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { GitRunOptions } from './GitCommandRunner';

export type RebasePlanAction = 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge';
export interface RebasePlanEntry { hash: string; action: RebasePlanAction; message?: string; }
export type GitCommand = (repoRoot: string, args: string[], options?: GitRunOptions) => Promise<string>;

export async function createRebaseSequenceEditor(plan: RebasePlanEntry[], progressPath?: string, controlPath?: string): Promise<{ path: string; command: string }> {
  const editorPath = path.join(os.tmpdir(), `repoflow-sequence-editor-${randomUUID()}.cjs`);
  const planBase64 = Buffer.from(JSON.stringify(plan), 'utf8').toString('base64');
  const source = [
    "const fs = require('node:fs');",
    "const plan = JSON.parse(Buffer.from(process.argv[2], 'base64').toString('utf8'));",
    "const progressPath = process.argv[3] === '-' ? '' : Buffer.from(process.argv[3], 'base64').toString('utf8');",
    "const controlPath = process.argv[4] === '-' ? '' : Buffer.from(process.argv[4], 'base64').toString('utf8');",
    "const todoPath = process.argv[5];",
    "const lines = fs.readFileSync(todoPath, 'utf8').split(/\\r?\\n/);",
    "const picks = lines.map((line) => [line.match(/^\\s*pick\\s+([0-9a-f]+)/i)?.[1], line]).filter(([hash]) => hash);",
    "const quote = (value) => \"'\" + value.replace(/'/g, \"'\\\\''\") + \"'\";",
    "const applyAction = (line, action, message) => { if (action === 'reword') { const code = \"const cp=require('node:child_process');const m=Buffer.from(process.argv[1],'base64').toString('utf8');cp.execFileSync('git',['commit','--amend','-m',m],{stdio:'inherit'});\"; return [line.replace(/^\\s*pick\\b/, 'pick'), 'exec ' + quote(process.execPath) + ' -e ' + quote(code) + ' ' + Buffer.from(message.trim(), 'utf8').toString('base64')]; } return [line.replace(/^\\s*pick\\b/, action)]; };",
    "const ordered = plan.some(({ action }) => action === 'merge') ? lines.flatMap((line) => { const match = line.match(/^\\s*pick\\s+([0-9a-f]+)/i); if (!match) return [line]; const item = plan.find(({ hash }) => hash.startsWith(match[1])); if (!item) throw new Error('Commit missing from rebase todo: ' + match[1]); return applyAction(line, item.action, item.message); }) : plan.flatMap(({ hash, action, message }) => { const line = picks.find(([shortHash]) => hash.startsWith(shortHash))?.[1]; if (!line) throw new Error('Commit missing from rebase todo: ' + hash); return applyAction(line, action, message); });",
    "const isCommitLine = (line) => /^\\s*(?:pick|squash|fixup|edit)\\s+[0-9a-f]+/i.test(line) || /^\\s*merge\\s+-[Cc]\\s+[0-9a-f]+/i.test(line);",
    "const interactiveSequence = progressPath && controlPath ? (() => { const commits = ordered.filter(isCommitLine); let completed = 0; return ordered.flatMap((line, index) => { if (!isCommitLine(line)) { const previous = ordered[index - 1]; const previousHash = previous?.match(/^\\s*pick\\s+([0-9a-f]+)/i)?.[1]; const previousItem = previousHash ? plan.find(({ hash }) => hash.startsWith(previousHash)) : undefined; if (/^\\s*exec\\b/i.test(line) && previousItem?.action === 'reword') { const step = { completed, total: commits.length, commitHash: previousItem.hash }; return [line, makePause(step)]; } return [line]; } const match = line.match(/^\\s*(?:pick|squash|fixup|edit)\\s+([0-9a-f]+)/i) || line.match(/^\\s*merge\\s+-[Cc]\\s+([0-9a-f]+)/i); const item = plan.find(({ hash }) => hash.startsWith(match[1])); if (!item) return [line]; completed += 1; if (item.action === 'edit' || item.action === 'reword') return [line]; return [line, makePause({ completed, total: commits.length, commitHash: item.hash })]; }); })() : undefined;",
    "const progressOnlySequence = progressPath && !controlPath ? (() => { const total = ordered.filter(isCommitLine).length; let completed = 0; return ordered.flatMap((line) => { if (!isCommitLine(line)) return [line]; const match = line.match(/^\\s*(?:pick|squash|fixup|edit)\\s+([0-9a-f]+)/i) || line.match(/^\\s*merge\\s+-[Cc]\\s+([0-9a-f]+)/i); if (!match) return [line]; completed += 1; const value = `${completed}/${total} ${match[1].slice(0, 7)}`; const progress = Buffer.from(progressPath, 'utf8').toString('base64'); const data = Buffer.from(value, 'utf8').toString('base64'); const code = \"const fs=require('node:fs');const p=Buffer.from(process.argv[1],'base64').toString('utf8');fs.writeFileSync(p,Buffer.from(process.argv[2],'base64').toString('utf8'));\"; return ['exec ' + quote(process.execPath) + ' -e ' + quote(code) + ' ' + progress + ' ' + data, line]; }); })() : undefined;",
    "const sequence = interactiveSequence ?? progressOnlySequence ?? ordered;",
    "function makePause(step) { const progress = Buffer.from(progressPath, 'utf8').toString('base64'); const control = Buffer.from(controlPath, 'utf8').toString('base64'); const data = Buffer.from(JSON.stringify(step), 'utf8').toString('base64'); const code = \"const fs=require('node:fs');const p=Buffer.from(process.argv[1],'base64').toString('utf8');const c=Buffer.from(process.argv[2],'base64').toString('utf8');const s=JSON.parse(Buffer.from(process.argv[3],'base64').toString('utf8'));fs.writeFileSync(p,JSON.stringify({...s,phase:'review'}));const wait=new Int32Array(new SharedArrayBuffer(4));while(!fs.existsSync(c))Atomics.wait(wait,0,0,100);const action=fs.readFileSync(c,'utf8').trim();fs.rmSync(c,{force:true});if(action==='abort')process.exit(125);if(action==='skip')process.exit(124);fs.writeFileSync(p,JSON.stringify({...s,phase:'applying'}));\"; return 'exec ' + quote(process.execPath) + ' -e ' + quote(code) + ' ' + progress + ' ' + control + ' ' + data; }",
    "fs.writeFileSync(todoPath, sequence.join('\\n') + '\\n');"
  ].join('\n');
  await fs.writeFile(editorPath, source, 'utf8');
  const progressBase64 = progressPath ? Buffer.from(progressPath, 'utf8').toString('base64') : '-';
  const controlBase64 = controlPath ? Buffer.from(controlPath, 'utf8').toString('base64') : '-';
  return { path: editorPath, command: `"${process.execPath}" "${editorPath}" ${planBase64} ${progressBase64} ${controlBase64}` };
}

export async function preflightRebasePlan(
  repoRoot: string,
  onto: string,
  plan: RebasePlanEntry[],
  runGit: GitCommand,
  runPlan: (root: string, baseRef: string, items: RebasePlanEntry[]) => Promise<unknown>
): Promise<{ conflicts: string[]; conflictCommit?: { hash: string; subject: string } }> {
  const worktreePath = path.join(os.tmpdir(), `repoflow-rebase-check-${randomUUID()}`);
  await runGit(repoRoot, ['worktree', 'add', '--detach', worktreePath, 'HEAD']);
  const unmergedPaths = async () => (await runGit(worktreePath, ['diff', '--name-only', '--diff-filter=U', '-z'], { logErrors: false }).catch(() => '')).split('\0').filter(Boolean);
  const stoppedCommit = async () => {
    const stateFiles: Array<[string, boolean]> = [['rebase-merge/done', true], ['rebase-merge/git-rebase-todo', false]];
    for (const [statePath, last] of stateFiles) {
      const gitPath = (await runGit(worktreePath, ['rev-parse', '--git-path', statePath], { logErrors: false }).catch(() => '')).trim();
      if (!gitPath) continue;
      const text = await fs.readFile(path.isAbsolute(gitPath) ? gitPath : path.join(worktreePath, gitPath), 'utf8').catch(() => '');
      const lines = text.split(/\r?\n/);
      if (last) lines.reverse();
      const command = lines.find((line) => /^\s*(?:pick|squash|fixup|edit|merge\s+-[Cc])\s+[0-9a-f]+/i.test(line));
      const commandHash = command?.match(/^\s*(?:pick|squash|fixup|edit)\s+([0-9a-f]+)|^\s*merge\s+-[Cc]\s+([0-9a-f]+)/i);
      const prefix = commandHash?.[1] ?? commandHash?.[2];
      const original = prefix ? plan.find((item) => item.hash.startsWith(prefix)) : undefined;
      if (original) {
        const subject = await runGit(worktreePath, ['show', '-s', '--format=%s', original.hash], { logErrors: false }).catch(() => '');
        return { hash: original.hash, subject: subject.trim() };
      }
    }
    for (const statePath of ['rebase-merge/stopped-sha', 'rebase-apply/original-commit']) {
      const gitPath = (await runGit(worktreePath, ['rev-parse', '--git-path', statePath], { logErrors: false }).catch(() => '')).trim();
      if (!gitPath) continue;
      const hash = (await fs.readFile(path.isAbsolute(gitPath) ? gitPath : path.join(worktreePath, gitPath), 'utf8').catch(() => '')).trim();
      if (!hash) continue;
      const metadata = (await runGit(worktreePath, ['show', '-s', '--format=%H%x1f%s', hash], { logErrors: false }).catch(() => '')).split('\x1f');
      if (metadata[0]) {
        const subject = metadata[1] ?? '';
        for (const item of plan) {
          const originalSubject = await runGit(worktreePath, ['show', '-s', '--format=%s', item.hash], { logErrors: false }).catch(() => '');
          if (originalSubject.trim() === subject) return { hash: item.hash, subject };
        }
        return { hash: metadata[0], subject };
      }
    }
    return undefined;
  };
  try {
    try {
      await runPlan(worktreePath, onto, plan);
    } catch (error) {
      const conflicts = await unmergedPaths();
      if (conflicts.length > 0) return { conflicts, conflictCommit: await stoppedCommit() };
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
        if (conflicts.length > 0) return { conflicts, conflictCommit: await stoppedCommit() };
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
