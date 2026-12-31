import type { CommitAnalysisService } from '../../application/analysis/CommitAnalysisService';
import * as vscode from 'vscode';
import type { HubRow, PullAction, PullResult, SavedSearch } from '../../shared/protocol';
import type { GitHubRequests } from './GitHubRequests';

type Input = Extract<PullAction, { action: 'hub' | 'hubTask' | 'readiness' }>;
type Issue = { number: number; title: string; body?: string; pull_request?: unknown; user?: { login: string } };
type Run = { id: number; display_title: string; name: string; head_branch: string; status: string; conclusion?: string };

export async function runHub(input: Input, slug: string, account: string, workspace: vscode.Memento, http: GitHubRequests,
  token: string, cancel: AbortSignal, valid: () => boolean, events: HubRow[], analysis: CommitAnalysisService): Promise<PullResult> {
  const check = () => {
    cancel.throwIfAborted();
    if (!valid()) throw new Error('GitHub session changed.');
  };
  const base = 'https://api.github.com/repos/' + slug;
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const signal = () => AbortSignal.any([cancel, AbortSignal.timeout(30000)]);
  const call = async (path: string, body?: object) => {
    check();
    const response = await http.request(path === 'graphql' ? 'https://api.github.com/graphql' : base + path, {
      headers, redirect: 'error', signal: signal(), method: body ? 'POST' : 'GET', body: body && JSON.stringify(body)
    }, 'version' in input && !input.version ? 25000 : 0);
    if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + '. Check repository access and permissions.');
    check();
    return response;
  };
  const [owner, name] = slug.split('/');
  async function graphql<T>(query: string, variables: object): Promise<T> {
    const result = await (await call('graphql', { query, variables })).json() as { data?: T; errors?: { message: string }[] };
    if (result.errors?.length || !result.data) throw new Error(result.errors?.[0]?.message ?? 'GitHub data unavailable.');
    return result.data;
  }
  if (input.action === 'hub') {
    if (input.page === 'Notifications') return { rows: events, more: false };
    if (!Number.isSafeInteger(input.offset) || input.offset < 1) throw new Error('Invalid page.');
    const suffix = 'per_page=30&page=' + input.offset;
    if (input.page === 'Releases') {
      const response = await call('/releases?' + suffix);
      const releases = await response.json() as { id: number; tag_name: string; name: string; draft: boolean; prerelease: boolean; body?: string }[];
      return { rows: releases.map(r => ({ id: r.id, title: r.name || r.tag_name, status: r.draft ? 'Draft' : r.prerelease ? 'Pre-release' : 'Published',
        detail: r.tag_name, body: r.body })), more: !!response.headers.get('link')?.includes('rel="next"') };
    }
    if (input.page === 'Actions') {
      const response = await call('/actions/runs?' + suffix);
      const runs = (await response.json() as { workflow_runs: Run[] }).workflow_runs;
      return { rows: runs.map(r => ({ id: r.id, title: r.display_title || r.name, detail: r.name + ' · ' + r.head_branch,
        status: r.conclusion ?? r.status })), more: !!response.headers.get('link')?.includes('rel="next"') };
    }
    const response = await call('/issues?state=open&' + suffix);
    const issues = await response.json() as Issue[];
    return { rows: issues.filter(i => !i.pull_request).map(i => ({ id: i.number, title: i.title, body: i.body ?? '',
      detail: '@' + (i.user?.login ?? 'ghost'), status: 'Open' })), more: !!response.headers.get('link')?.includes('rel="next"') };
  }
  if (input.action === 'readiness') {
    type Pull = { baseRefName: string; baseRef?: { associatedPullRequests: { nodes: { number: number; title: string; headRefName: string; isCrossRepository: boolean }[] } }; headRefOid: string; reviewDecision?: string; latestOpinionatedReviews: { nodes: { state: string }[]; pageInfo: { hasNextPage: boolean } };
      commits: { nodes: { commit: { statusCheckRollup?: { state: string } } }[] }; reviewThreads: { nodes: { isResolved: boolean }[]; pageInfo: { hasNextPage: boolean } } };
    const data = await graphql<{ repository: { pullRequest: Pull } }>(`query($owner:String!,$name:String!,$number:Int!){
      repository(owner:$owner,name:$name){ pullRequest(number:$number){ headRefOid reviewDecision baseRefName
        baseRef { associatedPullRequests(first: 30, states: [OPEN]) { nodes { number title headRefName isCrossRepository } } }
        latestOpinionatedReviews(first:100){nodes{state} pageInfo{hasNextPage}}
        commits(last:1){ nodes{commit{statusCheckRollup{state}}} }
        reviewThreads(first:100){nodes{isResolved} pageInfo{hasNextPage}}
      }}}`, { owner, name, number: input.number });
    const pr = data.repository.pullRequest;
    if (!pr || pr.headRefOid !== input.sha) throw new Error('Revision changed. Refresh the PR.');
    return { readiness: { dependencies: pr.baseRef?.associatedPullRequests.nodes.filter(p => !p.isCrossRepository && p.headRefName === pr.baseRefName && p.number !== input.number).map(p => '#' + p.number + ' · ' + p.title), checks: pr.commits.nodes[0]?.commit.statusCheckRollup?.state ?? 'No checks',
      decision: pr.reviewDecision ?? 'No decision', approvals: pr.latestOpinionatedReviews.nodes.filter(r => r.state === 'APPROVED').length,
      unresolved: pr.reviewThreads.nodes.filter(t => !t.isResolved).length,
      partial: pr.reviewThreads.pageInfo.hasNextPage || pr.latestOpinionatedReviews.pageInfo.hasNextPage } };
  }
  const done = (completed: string) => ({ completed });
  if (input.task === 'filters' && input.search) {
    const key = 'filters.' + account;
    const saved = workspace.get<Array<{ slug: string; label: string; search: SavedSearch }>>(key, []);
    const options = saved.filter(s => s.slug === slug);
    const pick = await vscode.window.showQuickPick(['$(add) Save current filter', ...options.map(s => s.label), '$(trash) Delete a filter'], { title: 'Saved filters · ' + slug });
    if (!pick) return done('');
    const selected = options.find(s => s.label === pick);
    if (selected) return { savedSearch: selected.search };
    const remove = pick.startsWith('$(trash)');
    const label = remove ? await vscode.window.showQuickPick(options.map(s => s.label), { title: 'Delete saved filter' })
      : (await vscode.window.showInputBox({ title: 'Save current PR filter', validateInput: value => !value.trim() || value.includes('$(') || options.some(o => o.label === value.trim()) ? 'Enter a unique name.' : undefined }))?.trim();
    if (!label) return done('');
    check();
    await workspace.update(key, remove ? saved.filter(s => s.slug !== slug || s.label !== label) : [...saved, { slug, label, search: input.search }]);
    return done(remove ? 'Filter removed.' : 'Filter saved.');
  }
  if (input.task === 'release') {
    const tags = await (await call('/tags?per_page=100')).json() as { name: string }[];
    if (!tags.length) throw new Error('Publish a tag before creating a release.');
    const tag = await vscode.window.showQuickPick(tags.map(t => t.name), { title: 'Release tag · ' + slug });
    if (!tag) return done('');
    const mode = await vscode.window.showQuickPick(['GitHub notes', 'Rewrite GitHub notes with Copilot'], { title: 'Release notes for ' + tag });
    if (!mode) return done('');
    const generated = await (await call('/releases/generate-notes', { tag_name: tag })).json() as { body: string };
    check();
    const body = mode === 'GitHub notes' ? generated.body : await analysis.workflowNotes('release', generated.body);
    const title = await vscode.window.showInputBox({ title: 'Release title', value: tag });
    if (!title) return done('');
    const choice = await vscode.window.showWarningMessage('Create ' + title + ' for ' + slug + ' at ' + tag + '?',
      { modal: true, detail: body }, 'Save draft', 'Publish release');
    if (!choice) return done('');
    await call('/releases', { tag_name: tag, name: title, body, draft: choice === 'Save draft' });
    return done(choice === 'Save draft' ? 'Release draft saved.' : 'Release published.');
  }
  const id = input.id;
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid GitHub item.');
  if (input.task === 'branch') {
    const data = await graphql<{ repository: { id: string; defaultBranchRef: { target: { oid: string } }; issue: { id: string } } }>(
      'query($owner:String!,$name:String!,$id:Int!){repository(owner:$owner,name:$name){id defaultBranchRef{target{oid}} issue(number:$id){id}}}', { owner, name, id });
    const branch = await vscode.window.showInputBox({ title: 'Create linked branch on ' + slug + ' from the default branch', value: 'feature/issue-' + id,
      validateInput: value => /^[a-zA-Z0-9][\w./-]*$/.test(value) && !value.includes('..') ? undefined : 'Enter a valid branch name.' });
    if (!branch) return done('');
    const r = data.repository;
    await graphql('mutation($input:CreateLinkedBranchInput!){createLinkedBranch(input:$input){linkedBranch{id}}}',
      { input: { issueId: r.issue.id, repositoryId: r.id, oid: r.defaultBranchRef.target.oid, name: branch } });
    return done('Created ' + branch + ' on GitHub.');
  }
  const run = '/actions/runs/' + id;
  if (input.task === 'logs' || input.task === 'diagnose') {
    const jobs = (await (await call(run + '/jobs?per_page=100')).json() as { jobs: { id: number; name: string; status: string }[] }).jobs;
    const job = await vscode.window.showQuickPick(jobs.map(j => ({ label: j.name, description: j.status, id: j.id })), { title: 'Workflow job logs' });
    if (!job) return done('');
    check();
    const redirect = await http.stream(base + '/actions/jobs/' + job.id + '/logs', { headers, redirect: 'manual', signal: signal() });
    const location = redirect.headers.get('location');
    if (!location || redirect.status !== 302) throw new Error('Job logs unavailable. Check permissions or wait for completion.');
    const url = new URL(location);
    if (url.protocol !== 'https:' || !/\.(blob\.core\.windows\.net|githubusercontent\.com|actions\.github\.com)$/.test(url.hostname)) throw new Error('Unsupported job log host.');
    const response = await http.stream(url.href, { redirect: 'error', signal: signal() });
    if (!response.ok || !response.body) throw new Error('Job logs unavailable.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let content = '';
    try {
      while (content.length < 2000000) {
        const chunk = await reader.read();
        if (chunk.done) break;
        content += decoder.decode(chunk.value, { stream: true });
      }
    } finally { await reader.cancel(); }
    check();
    if (content.length >= 2000000) content += '\n[Log preview truncated]';
    if (input.task === 'diagnose') {
      const excerpt = content.slice(-18000).replace(/(authorization|token|password|secret|api[_-]?key)\s*[:=].*/gi, '$1: [redacted]');
      if (!await vscode.window.showWarningMessage('Send the log excerpt to Copilot?', {
        modal: true, detail: 'Logs can contain sensitive information. Review this excerpt before sending.\n\n' + excerpt
      }, 'Analyze')) return done('');
      check();
      const report = await analysis.workflowNotes('diagnose', excerpt);
      check();
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'markdown', content: report }));
      return done('Analysis opened.');
    }
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'log', content }));
    return done('Job log opened.');
  }
  if (input.task !== 'cancel' && input.task !== 'rerun') throw new Error('Unknown action.');
  const label = input.task === 'cancel' ? 'Cancel run' : 'Re-run workflow';
  if (!await vscode.window.showWarningMessage(label + ' #' + id + ' in ' + slug + '?', { modal: true }, 'Confirm')) return done('');
  await call(run + '/' + input.task, {});
  return done('Workflow request submitted.');
}
