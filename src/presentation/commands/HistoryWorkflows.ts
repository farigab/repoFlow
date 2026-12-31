import { withGitWrite } from '../../infrastructure/git/GitWrites';
import * as vscode from 'vscode';
import type { GitRepository } from '../../core/ports/GitRepository';
import type { GitCommandRunner } from '../../infrastructure/git/GitCommandRunner';
import { assertCommitHash } from '../../shared/gitInputValidation';

export async function historyWorkflow(tool: string, root: string, repo: GitRepository, runner: GitCommandRunner, refresh: () => void, day?: string) {
  const git = (...args: string[]) => runner.run(root, args, { logCommand: false });
  if (tool === 'checkpoint') {
    const head = await repo.resolveHeadHash(root);
    if (await vscode.window.showInformationMessage('Save a checkpoint at ' + head.slice(0, 8) + '?', {
      modal: true, detail: 'Saves committed history only. Use Git Stash for uncommitted changes. The ten latest history backups are retained.'
    }, 'Save checkpoint')) {
      await repo.checkpoint(root, true);
      refresh();
    }
    return;
  }
  if (tool === 'heatmap') {
    let pick = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? { label: day } : undefined;
    if (!pick) {
      const raw = await git('log', '--branches', '--remotes', '--since=1 year ago', '--date=short', '--format=%cd');
      const counts = new Map<string, number>();
      for (const day of raw.split('\n')) if (day) counts.set(day, (counts.get(day) ?? 0) + 1);
      const days = [...counts.keys()].sort().reverse();
      const peak = Math.max(1, ...counts.values());
      pick = await vscode.window.showQuickPick(days.map(day => ({
        label: day, description: '█'.repeat(Math.ceil(16 * counts.get(day)! / peak)) + '  ' + counts.get(day) + ' commits'
      })), { title: 'Commit activity · past year', placeHolder: 'Select a day to browse commits' });
    }
    if (!pick) return;
    const entries = (await git('log', '--branches', '--remotes', '--date=short', '--format=%cd%x09%H%x09%s', '--since=1 year ago')).split('\n')
      .filter(row => row.startsWith(pick.label)).map(row => {
        const [, hash, ...label] = row.split('\t');
        return { label: label.join(' '), description: hash.slice(0, 8), hash };
      });
    return (await vscode.window.showQuickPick(entries, { title: pick.label }))?.hash;
  }
  if (tool === 'multiPick') {
    const head = await repo.resolveHeadHash(root);
    const branch = await git('branch', '--show-current');
    if (!branch || await git('status', '--porcelain')) throw new Error('Check out a target branch with a clean working tree.');
    const rows = (await git('log', '--branches', '--remotes', '--not', 'HEAD', '--no-merges', '--topo-order', '-500', '--format=%H%x09%s')).split('\n').filter(Boolean)
      .map(line => {
        const [hash, ...subject] = line.split('\t');
        return { hash: assertCommitHash(hash), label: subject.join(' '), description: hash.slice(0, 8) };
      });
    if (!rows.length) throw new Error('No new non-merge commits on other branches.');
    const selection = await vscode.window.showQuickPick(rows, { title: 'Cherry-pick onto ' + branch, canPickMany: true, matchOnDescription: true });
    if (!selection?.length) return;
    const ordered = rows.filter(row => selection.includes(row)).reverse();
    if (!await vscode.window.showWarningMessage('Apply ' + ordered.length + ' commits to ' + branch + '?', {
      modal: true, detail: ordered.map(row => row.description + '  ' + row.label).join('\n')
    }, 'Cherry-pick')) return;
    await withGitWrite(root, 'cherry-pick', async () => {
      if (head !== await repo.resolveHeadHash(root) || branch !== await git('branch', '--show-current') || await git('status', '--porcelain')) {
        throw new Error('Target changed. Review and retry.');
      }
      await repo.checkpoint(root);
      try { await git('cherry-pick', ...ordered.map(row => row.hash)); }
      finally { repo.clearTransientCaches(); refresh(); }
    });
    return;
  }
  const branches = await repo.getBranches(root);
  const locals = branches.filter(b => !b.remote);
  let target: string | undefined;
  if (tool === 'quickSwitch') {
    target = await git('rev-parse', '--abbrev-ref', '@{-1}').catch(() => '');
    if (!locals.some(b => b.shortName === target && !b.current)) throw new Error('No previous local branch available.');
  } else if (tool === 'health') {
    const [dates, merged] = await Promise.all([
      git('for-each-ref', '--format=%(refname)%09%(committerdate:unix)', 'refs/heads'),
      git('for-each-ref', '--merged=HEAD', '--format=%(refname)', 'refs/heads')
    ]);
    const ages = new Map(dates.split('\n').map(line => {
      const [name, stamp] = line.split('\t');
      return [name, Math.floor((Date.now() / 1000 - Number(stamp)) / 86400)];
    }));
    const integrated = new Set(merged.split('\n'));
    const items = locals.map(b => {
      const days = ages.get(b.name) ?? 0;
      const flags = [b.current && 'Current', !b.current && integrated.has(b.name) && 'Merged into HEAD',
        !b.upstream ? 'No upstream' : !branches.some(r => r.shortName === b.upstream) ? 'Upstream gone' : b.upstream,
        b.ahead && b.behind ? 'Diverged' : '', b.ahead && 'Ahead ' + b.ahead, b.behind && 'Behind ' + b.behind,
        days >= 90 && 'Inactive'].filter(Boolean);
      return { label: b.shortName, description: flags.join(' · '), detail: 'Last commit ' + days + ' days ago', current: b.current };
    });
    const pick = await vscode.window.showQuickPick(items, { title: 'Branch health · local refs', placeHolder: 'Filter by status or select a branch to switch', matchOnDescription: true });
    if (!pick || pick.current) return;
    target = pick.label;
  }
  if (target) {
    await repo.checkout(root, target);
    refresh();
  }
}
