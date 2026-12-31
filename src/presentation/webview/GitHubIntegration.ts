import { runHub } from './RepositoryHub';
import { GitHubRequests } from './GitHubRequests';
import type { CommitAnalysisService } from '../../application/analysis/CommitAnalysisService';
import type { PullActivity, PullFile } from '../../shared/protocol';
import type { GitRepository } from '../../core/ports/GitRepository';
import { checkDetails, assign, details, discussion, pullFiles, fileInfo, loadStats, options, pages } from './PullData';
import * as vscode from 'vscode';
import { reviewProgress } from './ReviewProgress';
import type { LineComment } from '../diff/ReviewEditor';
import type { ReviewThread } from '../../shared/protocol';
import { PullDiffProvider } from '../diff/PullDiffProvider';
import type { ExtensionToWebviewMessage, GitHubAuth, GitHubPage, GitHubRemote, PullResult } from '../../shared/protocol';
import type { MessageHandlerMap, PayloadFor } from './GitGraphMessageTypes';

interface NativeGit {
  getAPI(version: 1): {
    repositories: Array<{
      rootUri: vscode.Uri;
      state: { HEAD?: { name?: string }; remotes: Array<{ name: string; fetchUrl?: string; pushUrl?: string }> };
    }>;
  };
}

interface Pull {
  node_id: string; merged_at?: string; state: 'open' | 'closed';
  number: number; title: string; updated_at: string; draft?: boolean;
  user: { login: string; id: number } | null;
  requested_reviewers?: Array<{ id: number }>;
  head: { ref: string; repo?: { full_name: string } }; base: { ref: string };
}

const disabledKey = 'repoFlow.github.disconnected';
const slugPattern = /^[\w-]+\/[\w.-]+$/;

async function repositories(): Promise<GitHubRemote[]> {
  const git = await vscode.extensions.getExtension<NativeGit>('vscode.git')?.activate();
  const results: GitHubRemote[] = [];
  for (const repo of git?.getAPI(1).repositories ?? []) {
    for (const remote of repo.state.remotes) {
      const url = remote.fetchUrl || remote.pushUrl || '';
      const slug = /^(?:https?:\/\/(?:[^/]+@)?github\.com\/|git@github\.com:|ssh:\/\/(?:git@)?github\.com(?::22)?\/)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1];
      if (slug && !/^\.{1,2}$/.test(slug.split('/')[1])) {
        results.push({ current: repo.state.HEAD?.name, root: repo.rootUri.fsPath, remote: remote.name, slug });
      }
    }
  }
  return results;
}

export class GitHubIntegration {
  private readonly http: GitHubRequests;
  private revision = 0;
  private idlePolls = 0;
  private previousRoot = '';
  private lastActivity = '';
  private nextPoll = 0;
  private signingIn = false;
  private account?: string;
  private readonly reviewFiles = new Map<string, Map<string, string>>();
  private readonly threads = new Map<string, ReviewThread[]>();
  readonly diffs = new PullDiffProvider();
  private readonly reads = new Map<string, AbortController>();
  private readonly pending = new Set<AbortController>();

  constructor(private readonly state: vscode.Memento, private readonly workspace: vscode.Memento,
    private readonly send: (message: ExtensionToWebviewMessage) => Promise<void>,
    private readonly analysis: CommitAnalysisService,
    private readonly repository: GitRepository,
    private readonly refresh: () => Promise<void>,
    log: (message: string) => void) {
    this.http = new GitHubRequests(log);
  }

  dispose() { this.invalidate(); this.changed.dispose(); }

  pausePolling() { this.poll?.abort(); }

  private openPulls(slug: string, token: string, signal: AbortSignal, force = false) {
    return pages<Pull>(async path => {
      const response = await this.http.request('https://api.github.com/repos/' + slug + path, {
        headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal
      }, force ? 0 : 90000);
      if (!response.ok) throw new Error('Could not read open pull requests.');
      return response;
    }, '/pulls?state=open');
  }

  handlers(): MessageHandlerMap {
    return {
      saveDraft: async ({ account, key, value }) => {
        if (!this.account || this.disabled || account !== this.account || key.length > 4096) return;
        const id = 'drafts.' + account;
        const drafts = { ...this.workspace.get<Record<string, unknown>>(id, {}) };
        delete drafts[key];
        if (value !== undefined) drafts[key] = value;
        await this.workspace.update(id, Object.fromEntries(Object.entries(drafts).slice(-40)));
      },
      checkGitHubAuth: () => this.check(),
      signInToGitHub: async () => { await this.connect(); },
      disconnectGitHub: async () => {
        const account = this.account;
        this.account = undefined;
        this.invalidate();
        await this.state.update(disabledKey, true);
        if (account) {
          await this.workspace.update('drafts.' + account, undefined);
          await this.workspace.update('filters.' + account, undefined);
        }
        this.refreshBadges();
        await this.status();
      },
      pollReviews: payload => this.pollReviews(payload.root),
      githubCompose: payload => this.compose(payload),
      cancelGitHubRead: async ({ request }) => { this.reads.get(request)?.abort(); },
      githubPulls: payload => this.list(payload),
      githubLink: async ({ slug, number, copy }) => {
        if (this.disabled || !slugPattern.test(slug) || !Number.isSafeInteger(number) || number < 1) return;
        const url = `https://github.com/${slug}/pull/${number}`;
        if (copy) {
          await vscode.env.clipboard.writeText(url);
          await this.send({ type: 'notification', payload: { kind: 'info', message: 'Link copied' } });
        } else {
          await vscode.env.openExternal(vscode.Uri.parse(url));
        }
      }
    };
  }

  private get disabled() { return this.state.get<boolean>(disabledKey, false); }

  private readonly changed = new vscode.EventEmitter<void>();
  readonly onBadgesChanged = this.changed.event;
  private readonly badges = new Map<string, { time: number; entries: Map<string, string> }>();
  private refreshBadges() {
    this.badges.clear();
    this.changed.fire();
  }

  branchBadges(root: string) {
    const previous = this.badges.get(root);
    if (!vscode.window.state.focused) return previous?.entries ?? new Map<string, string>();
    if (previous && Date.now() - previous.time < 120000) return previous.entries;
    const cache = { time: Date.now(), entries: previous?.entries ?? new Map<string, string>() };
    this.badges.set(root, cache);
    void this.readBadges(root).then(entries => {
      if (this.badges.get(root) !== cache) return;
      cache.entries = entries;
      this.changed.fire();
    }).catch(() => { /* Keep local branch browsing available offline. */ });
    return cache.entries;
  }

  private async readBadges(root: string) {
    const entries = new Map<string, string>();
    if (this.disabled) return entries;
    const session = await vscode.authentication.getSession('github', ['repo'], { silent: true });
    if (!session || this.disabled) return entries;
    const normalize = (value: string) => process.platform === 'win32' ? value.replaceAll('\\', '/').toLowerCase() : value;
    const remotes = (await repositories()).filter(repo => normalize(repo.root) === normalize(root));
    const preferred = remotes.find(repo => repo.remote === 'origin') ?? remotes[0];
    const revision = this.revision;
    for (const repo of remotes) {
      if (revision !== this.revision || session.account.id !== this.account) return entries;
      const pulls = await this.openPulls(repo.slug, session.accessToken, AbortSignal.timeout(30000));
      for (const pull of pulls) {
        if (pull.head.repo?.full_name.toLowerCase() !== repo.slug.toLowerCase()) continue;
        const key = repo.remote + '/' + pull.head.ref;
        const label = [entries.get(key), '#' + pull.number].filter(Boolean).join(', ');
        entries.set(key, label);
        if (preferred === repo) entries.set('local:' + pull.head.ref, label);
      }
    }
    return entries;
  }

  private readonly events: Array<{ slug: string; id: number; title: string; detail: string; status: string }> = [];
  private record(slug: string, id: number, title: string, status: string) {
    this.events.unshift({ slug, id, title, status, detail: new Date().toISOString() });
    this.events.splice(150);
  }
  private readonly reviews = new Map<string, Set<number>>();
  private readonly activity = new Map<string, Map<number, { updated: string; comment: string; approval: string; ci: string }>>();
  private poll?: AbortController;
  private async watchActivity(slug: string, pulls: Pull[], token: string, signal: AbortSignal) {
    const previous = this.activity.get(slug);
    const next = new Map(previous);
    const changes = new Map<number, PullActivity>();
    const changed = pulls.filter(pr => {
      const old = previous?.get(pr.number);
      return old?.updated !== pr.updated_at || (String(pr.user?.id) === this.account && !['SUCCESS', 'FAILURE', 'ERROR'].includes(old.ci));
    });
    const notices: string[] = [];
    const query = `query($ids:[ID!]!) { nodes(ids:$ids) { ... on PullRequest {
      commits(last:1) { nodes { commit { statusCheckRollup { state } } } }
      number comments(last:1) { nodes { createdAt } }
      reviews(last:1,states:[APPROVED]) { nodes { submittedAt } }
      notes:reviews(last:1,states:[COMMENTED,CHANGES_REQUESTED]) { nodes { submittedAt } }
    } } }`;
    for (let i = 0; i < changed.length; i += 50) {
      const batch = changed.slice(i, i + 50);
      const response = await this.http.request('https://api.github.com/graphql', {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables: { ids: batch.map(pr => pr.node_id) } })
      });
      type Reviews = { nodes: { submittedAt: string }[] };
      type Item = { commits?: { nodes: { commit: { statusCheckRollup?: { state: string } } }[] }; number: number; comments: { nodes: { createdAt: string }[] }; reviews: Reviews; notes: Reviews };
      const result = await response.json() as { data?: { nodes: (Item | null)[] } };
      signal?.throwIfAborted();
      for (const item of result.data?.nodes ?? []) {
        if (!item) continue;
        const updated = batch.find(pr => pr.number === item.number)?.updated_at;
        if (!updated) continue;
        const comment = [item.comments.nodes[0]?.createdAt ?? '', item.notes.nodes[0]?.submittedAt ?? ''].sort()[1] ?? '';
        const approval = item.reviews.nodes[0]?.submittedAt ?? '';
        const ci = item.commits?.nodes[0]?.commit.statusCheckRollup?.state ?? '';
        next.set(item.number, { updated, comment, approval, ci });
        const old = previous?.get(item.number);
        if (old && String(batch.find(pr => pr.number === item.number)?.user?.id) === this.account) {
          const events = [comment > old.comment && 'New comment', approval > old.approval && 'Approved',
            old.ci !== ci && ['FAILURE', 'ERROR'].includes(ci) && 'CI failed'].filter(Boolean);
          if (events.length) this.record(slug, item.number, batch.find(pr => pr.number === item.number)?.title ?? '', events.join(' · '));
          if (events.length) notices.push('#' + item.number + ' ' + events.join(', '));
        }
        if (old && (comment > old.comment || approval > old.approval)) {
          changes.set(item.number, { number: item.number, requested: false, comments: comment > old.comment, approval: approval > old.approval });
        }
      }
    }
    signal.throwIfAborted();
    const open = new Set(pulls.map(pr => pr.number));
    for (const number of next.keys()) if (!open.has(number)) next.delete(number);
    this.activity.set(slug, next);
    if (notices.length && vscode.workspace.getConfiguration('repoFlow').get('notifications.enabled', true)) void vscode.window.showInformationMessage(slug + ' · ' + notices.join(' · '));
    if (changes.size) await this.send({ type: 'pullActivity', payload: { slug, activity: [...changes.values()] } });
  }

  private async pollReviews(root: string, force = false) {
    if (this.disabled || !this.account || !vscode.window.state.focused) return;
    if (!force && this.previousRoot === root && (this.poll || Date.now() < this.nextPoll)) return;
    if (this.previousRoot !== root) {
      this.previousRoot = root;
      this.idlePolls = 0;
      this.lastActivity = '';
    }
    const revision = this.revision;
    this.poll?.abort();
    const controller = this.poll = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]);
    try {
      const session = await vscode.authentication.getSession('github', ['repo'], { silent: true });
      if (!session || session.account.id !== this.account) return;
      const normalize = (value: string) => process.platform === 'win32' ? value.replaceAll('\\', '/').toLowerCase() : value;
      const repos = (await repositories()).filter(item => normalize(item.root) === normalize(root));
      const repo = repos.find(item => item.remote === 'origin') ?? repos[0];
      if (!repo || revision !== this.revision) return;
      const pulls = await this.openPulls(repo.slug, session.accessToken, signal);
      if (revision !== this.revision) return;
      signal.throwIfAborted();
      const requests = pulls.filter(pr => pr.requested_reviewers?.some(user => String(user.id) === session.account.id));
      const previous = this.reviews.get(repo.slug);
      this.reviews.set(repo.slug, new Set(requests.map(pr => pr.number)));
      await this.send({ type: 'reviewCount', payload: { root, count: requests.length } });
      const added = previous && requests.filter(pr => !previous.has(pr.number));
      if (revision !== this.revision || signal.aborted) return;
      if (added?.length) {
        for (const pr of added) this.record(repo.slug, pr.number, pr.title, 'Review requested');
        if (vscode.workspace.getConfiguration('repoFlow').get('notifications.enabled', true)) void vscode.window.showInformationMessage('Review requested in ' + repo.slug + ' · ' + added.map(pr => '#' + pr.number).join(', '));
        await this.send({ type: 'pullActivity', payload: { slug: repo.slug,
          activity: added.map(pr => ({ number: pr.number, requested: true, comments: false, approval: false })) } });
      }
      await this.watchActivity(repo.slug, pulls, session.accessToken, signal);
      const signature = JSON.stringify(pulls.map(pr => [pr.number, pr.updated_at]));
      this.idlePolls = signature === this.lastActivity ? Math.min(this.idlePolls + 1, 2) : 0;
      this.lastActivity = signature;
      this.nextPoll = Date.now() + 120000 * 2 ** this.idlePolls - 1000;
    } catch {
      if (!signal.aborted) this.nextPoll = Date.now() + 240000;
    } finally {
      if (this.poll === controller) this.poll = undefined;
    }
  }

  private invalidate() {
    this.http.clear();
    this.nextPoll = 0;
    this.previousRoot = '';
    this.reviewFiles.clear();
    this.threads.clear();
    this.diffs.clear();
    this.reviews.clear();
    this.poll?.abort();
    this.activity.clear();
    this.events.length = 0;
    this.revision++;
    this.refreshBadges();
    for (const controller of this.pending) controller.abort();
  }

  private status(session?: vscode.AuthenticationSession, extra?: Partial<GitHubAuth>) {
    if (this.account !== session?.account.id) this.invalidate();
    this.account = session?.account.id;
    return this.send({ type: 'githubAuthStatus', payload: {
      drafts: session ? this.workspace.get<Record<string, unknown>>('drafts.' + session.account.id, {}) : {},
      connected: !!session, accountLabel: session?.account.label, avatarId: session?.account.id, ...extra
    } });
  }

  async check() {
    if (this.signingIn) return;
    const revision = this.revision;
    try {
      const session = this.disabled ? undefined : await vscode.authentication.getSession('github', ['repo'], { silent: true });
      if (revision !== this.revision) return;
      await this.status(session);
    } catch {
      if (revision === this.revision) await this.status(undefined, { error: 'Could not check your GitHub account in VS Code.' });
    }
  }

  private async connect() {
    if (this.signingIn) return;
    this.signingIn = true;
    this.invalidate();
    try {
      await this.status(undefined, { connecting: true });
      const revision = this.revision;
      const session = await vscode.authentication.getSession('github', ['repo'], {
        createIfNone: true, clearSessionPreference: true
      });
      if (revision !== this.revision) return;
      await this.state.update(disabledKey, undefined);
      await this.status(session);
      return session;
    } catch {
      await this.status(undefined, { error: 'Sign-in was canceled or unavailable. Check your connection and GitHub permissions in VS Code.' });
    } finally {
      this.signingIn = false;
    }
  }

  registerEditor(context: vscode.ExtensionContext) {
    this.diffs.editor.register(context, async (repo, input) => {
      await this.compose({ repo, input: { ...input, image: false }, request: 'native' });
    }, async (repo, input) => {
      if (!input.head || !input.number) return;
      await this.compose({ repo, request: 'native', input: { action: 'viewed', path: input.file.filename, number: input.number, head: input.head, viewed: true } });
    }, comment => this.postLine(comment));
  }

  private async postLine({ repo, input, side, line, text, reply }: LineComment) {
    if (this.disabled || !input.number || !input.head) throw new Error('Reconnect to GitHub and reopen the PR.');
    const session = await vscode.authentication.getSession('github', ['repo'], { silent: true });
    const selected = (await repositories()).find(item => item.root === repo.root && item.slug === repo.slug && item.remote === repo.remote);
    if (!selected || !session || session.account.id !== this.account || this.disabled) throw new Error('GitHub session or remote changed.');
    const url = 'https://api.github.com/repos/' + selected.slug + '/pulls/' + input.number;
    const headers = { Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' };
    const revision = this.revision;
    const current = await this.http.request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!current.ok || (await current.json() as { head: { sha: string } }).head.sha !== input.head || revision !== this.revision) {
      throw new Error('Refresh the PR before commenting. The revision or permissions changed.');
    }
    const body = reply ? { body: text } : { body: text, commit_id: input.head, path: input.file.filename, side, line };
    const response = await this.http.request(url + '/comments' + (reply ? '/' + reply + '/replies' : ''), {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error('GitHub declined the comment. Check permissions and select a line in the diff.');
    const posted = await response.json() as { id: number; user: { login: string } };
    await this.send({ type: 'reviewThreadChanged', payload: { slug: selected.slug, number: input.number } });
    return { id: posted.id, author: posted.user.login };
  }

  private async compose({ request, repo, input }: PayloadFor<'githubCompose'>) {
    const revision = this.revision;
    const controller = new AbortController();
    this.pending.add(controller);
    if (['hub', 'readiness', 'dashboard', 'auditPull', 'stats', 'options', 'checks', 'progress', 'details', 'files', 'discussion', 'templates', 'prepare', 'compare'].includes(input.action)) {
      this.reads.set(request, controller);
    }
    let result: PullResult;
    try {
      if (this.disabled) throw new Error('Reconnect to GitHub.');
      const selected = (await repositories()).find(item =>
        item.root === repo.root && item.remote === repo.remote && item.slug === repo.slug);
      if (!selected) throw new Error('The remote changed. Return to the list and refresh the repository.');
      const session = await vscode.authentication.getSession('github', ['repo'], { silent: true });
      if (!session || session.account.id !== this.account || revision !== this.revision) {
        throw new Error('Your session changed. Reconnect your account.');
      }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
      const api = async (path: string, body?: object, method = body ? 'POST' : 'GET') => {
        const ttl = input.action === 'options' ? 120000 :
          ['details', 'discussion', 'files', 'checks'].includes(input.action) && 'version' in input && input.version === 0
            && !/^\/pulls\/\d+$/.test(path) ? 30000 : 0;
        const response = await this.http.request('https://api.github.com/repos/' + selected.slug + path, {
          headers: { Authorization: 'Bearer ' + session.accessToken, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
          method, body: body && JSON.stringify(body), signal, redirect: 'error'
        }, ttl, input.action === 'files' && path.includes('/files?') ? input.sha + input.baseSha : '');
        if (!response.ok) {
          const info = await response.json().catch(() => null) as { message?: string; errors?: { message?: string }[] } | null;
          const detail = Array.isArray(info?.errors) && info.errors[0]?.message;
          throw new Error(detail || info?.message || (response.status === 403 ? 'Access denied or API rate limit reached.'
            : response.status === 404 ? 'Check that both branches are on GitHub and that you have access.'
            : 'GitHub could not complete the request (HTTP ' + response.status + ').'));
        }
        return response;
      };
      if (input.action === 'hub' || input.action === 'hubTask' || input.action === 'readiness') {
        result = await runHub(input, selected.slug, session.account.id, this.workspace, this.http, session.accessToken,
          controller.signal, () => !this.disabled && this.revision === revision, this.events.filter(event => event.slug === selected.slug), this.analysis);
      } else if (input.action === 'progress' || input.action === 'viewed') {
        result = await reviewProgress(selected.slug, input, session.accessToken, signal, this.http.request);
        if ('progress' in result && revision === this.revision) {
          this.threads.set(selected.slug + ':' + input.number + ':' + input.head, result.progress.threads);
        }
      } else if (input.action === 'copyPath') {
        await vscode.env.clipboard.writeText(input.path);
        result = { completed: 'Path copied' };
      } else if (input.action === 'dashboard') {
        const remotes = new Map((await repositories()).map(repo => [repo.slug.toLowerCase(), repo]));
        const unavailable: string[] = [];
        const rows = await Promise.all([...remotes.values()].map(async repo => {
          try {
            const pulls = await this.openPulls(repo.slug, session.accessToken, signal, input.version > 0);
            return pulls.map(pr => ({ repo, number: pr.number, title: pr.title, updated: pr.updated_at,
              mine: String(pr.user?.id) === session.account.id,
              review: !!pr.requested_reviewers?.some(user => String(user.id) === session.account.id) }));
          } catch { unavailable.push(repo.slug); return []; }
        }));
        result = { dashboard: rows.flat().sort((a, b) => b.updated.localeCompare(a.updated)), unavailable };
      } else if (input.action === 'auditPull') {
        const { files } = await pullFiles(api, input.number, input.sha, input.baseSha, true);
        const batches: string[] = [];
        for (const file of files) {
          const patch = file.patch;
          if (!patch) continue;
          for (let offset = 0; offset < patch.length; offset += 14000) {
            const section = '\n' + file.filename + '\n' + patch.slice(offset, offset + 14000);
            if (!batches.length || batches[batches.length - 1].length + section.length > 16000) batches.push('');
            batches[batches.length - 1] += section;
          }
        }
        if (!batches.length) throw new Error('No text patches available for review.');
        if (batches.length > 1 && !await vscode.window.showInformationMessage('Review all available patches in ' + batches.length + ' Copilot requests?', { modal: true }, 'Review')) throw new Error('Review canceled.');
        const reports: string[] = [];
        for (const batch of batches) {
          controller.signal.throwIfAborted();
          reports.push(await this.analysis.reviewPullChanges(batch));
        }
        const count = files.filter(file => file.patch).length;
        result = { audit: 'Reviewed available patches for ' + count + ' of ' + input.count + ' files. GitHub may omit or truncate patches.\n\n' + reports.join('\n\n---\n\n') };
      } else if (input.action === 'reviewFile') {
        try {
          result = { audit: await this.analysis.reviewPullChanges(input.path + '\n' + input.patch.slice(0, 12000)) };
        } catch {
          throw new Error('Copilot could not review this file. Check model access and retry.');
        }
      } else if (input.action === 'fileDiff') {
        const key = selected.slug + ':' + input.number + ':' + input.head;
        const patch = this.reviewFiles.get(key)?.get(input.file.filename) ?? '';
        await this.diffs.open(selected, input, patch, this.threads.get(key) ?? [], async (path, raw) => {
          const response = await this.http.stream('https://api.github.com/repos/' + selected.slug + path, {
            headers: { Authorization: 'Bearer ' + session.accessToken, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
            signal, redirect: 'error'
          });
          if (!response.ok) throw new Error('Could not read this revision from GitHub (HTTP ' + response.status + ').');
          return response;
        }, signal);
        result = { completed: 'Diff opened.' };
      } else if (input.action === 'checks') {
        result = await checkDetails(api, input.sha);
      } else if (input.action === 'manage') {
        const { number, sha, task } = input;
        if (!Number.isSafeInteger(number) || number < 1 || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid PR.');
        const path = '/pulls/' + number;
        const current = await (await api(path)).json() as {
          node_id: string; state: string; draft: boolean; mergeable: boolean | null; mergeable_state: string;
          head: { sha: string }; base: { ref: string }
        };
        if (current.head.sha !== sha) throw new Error('The PR changed. Refresh before continuing.');
        if (task.kind === 'checkout') {
          const branch = await this.repository.checkoutPullRequest(selected.root, selected.remote, number, sha);
          result = { completed: 'Checked out ' + branch };
          void this.refresh().catch(() => undefined);
        } else if (task.kind === 'comment') {
          if (!task.body.trim()) throw new Error('Enter a comment.');
          if (task.thread !== undefined && (!Number.isSafeInteger(task.thread) || task.thread < 1)) throw new Error('Invalid thread.');
          await api(task.thread ? path + '/comments/' + task.thread + '/replies' : '/issues/' + number + '/comments', { body: task.body.trim() });
          result = { completed: task.thread ? 'Reply posted.' : 'Comment posted.' };
        } else if (task.kind === 'review') {
          if (current.state !== 'open' || !['APPROVE', 'REQUEST_CHANGES'].includes(task.event)) throw new Error('Review unavailable.');
          if (task.event === 'REQUEST_CHANGES' && !task.body.trim()) throw new Error('Describe the changes you need.');
          await api(path + '/reviews', { event: task.event, commit_id: sha, body: task.body.trim() || undefined });
          result = { completed: 'Review submitted.' };
        } else if (task.kind === 'autoMerge') {
          if (current.state !== 'open' || current.base.ref !== task.base || !current.node_id || typeof task.enable !== 'boolean'
            || !['merge', 'rebase', 'squash'].includes(task.method)) throw new Error('Refresh the PR before updating auto-merge.');
          const label = task.enable ? 'Enable auto-merge' : 'Disable auto-merge';
          if (!await vscode.window.showWarningMessage(label + ' for ' + selected.slug + ' #' + number + '?', {
            modal: true, detail: task.enable ? 'GitHub will merge into ' + task.base + ' using ' + task.method + ' when requirements pass. This can happen immediately.' : 'Cancel automatic merging into ' + task.base + '.'
          }, label)) { result = { completed: '' }; }
          else {
            if (this.disabled || revision !== this.revision) throw new Error('Session changed.');
            const query = task.enable
              ? 'mutation($input:EnablePullRequestAutoMergeInput!){enablePullRequestAutoMerge(input:$input){pullRequest{id}}}'
              : 'mutation($input:DisablePullRequestAutoMergeInput!){disablePullRequestAutoMerge(input:$input){pullRequest{id}}}';
            const variables = { input: { pullRequestId: current.node_id, ...(task.enable ? { expectedHeadOid: sha, mergeMethod: task.method.toUpperCase() } : {}) } };
            const response = await this.http.request('https://api.github.com/graphql', {
              method: 'POST', redirect: 'error', signal, headers: { Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' },
              body: JSON.stringify({ query, variables })
            });
            const data = await response.json() as { data?: unknown; errors?: { message: string }[] };
            if (!response.ok || data.errors?.length || !data.data) throw new Error(data.errors?.[0]?.message ?? 'Auto-merge unavailable.');
            result = { completed: task.enable ? 'Auto-merge enabled.' : 'Auto-merge disabled.' };
          }
        } else if (task.kind === 'merge') {
          if (task.base !== current.base.ref) throw new Error('The target branch changed. Refresh and review the new target.');
          if (!['merge', 'squash', 'rebase'].includes(task.method) || current.state !== 'open' || current.draft ||
            !current.mergeable || !['clean', 'has_hooks'].includes(current.mergeable_state)) {
            throw new Error('Merge is blocked. Refresh and check the PR requirements.');
          }
          const merged = await (await api(path + '/merge', { sha, merge_method: task.method }, 'PUT')).json() as { merged: boolean; message: string };
          if (!merged.merged) throw new Error(merged.message);
          result = { completed: 'Merged into ' + current.base.ref + '.' };
          this.refreshBadges();
        } else throw new Error('Unknown PR action.');
        if (task.kind === 'review' || task.kind === 'merge') void this.pollReviews(selected.root, true);
      } else if (input.action === 'stats') {
        result = { stats: await loadStats(input.nodes, session.accessToken, signal, this.http.request) };
      } else if (input.action === 'details') {
        result = { details: await details(api, input.number) };
      } else if (input.action === 'discussion') {
        result = await discussion(api, input.number);
      } else if (input.action === 'files') {
        const { hunks, files } = await pullFiles(api, input.number, input.sha, input.baseSha);
        if (revision === this.revision) {
          const key = selected.slug + ':' + input.number + ':' + input.sha;
          this.reviewFiles.set(key, hunks);
          if (this.reviewFiles.size > 20) {
            const oldest = this.reviewFiles.keys().next().value;
            if (oldest) {
              this.reviewFiles.delete(oldest);
              this.threads.delete(oldest);
            }
          }
        }
        result = { files };
      } else if (input.action === 'options') {
        result = await options(api);
      } else if (input.action === 'templates') {
        // The contents endpoint defaults to the repository's default branch.
        type Entry = { name: string; path: string; type: string };
        const contents = (path: string) => api('/contents/' + path.split('/').map(encodeURIComponent).join('/'));
        const list = async (path: string) => (await contents(path)).json() as Promise<Entry[]>;
        const root = await list('');
        const parents = root.filter(item => item.type === 'dir' && /^(\.github|docs)$/i.test(item.name));
        const entries = root.concat(...await Promise.all(parents.map(item => list(item.path))));
        const files = entries.filter(item => item.type === 'file' && /^pull_request_template\.md$/i.test(item.name));
        for (const folder of entries.filter(item => item.type === 'dir' && /^pull_request_template$/i.test(item.name))) {
          files.push(...(await list(folder.path)).filter(item => item.type === 'file' && /\.md$/i.test(item.name)));
        }
        const templates = [];
        for (const file of files) {
          const blob = await (await contents(file.path)).json() as { content: string; encoding: string };
          if (blob.encoding === 'base64') {
            templates.push({ path: file.path, content: new TextDecoder().decode(Buffer.from(blob.content, 'base64')) });
          }
        }
        result = { templates };
      } else if (input.action === 'prepare') {
        const metadata = await (await api('')).json() as { default_branch: string };
        const branches: string[] = [];
        for (let page = 1; ; page++) {
          const response = await api('/branches?per_page=100&page=' + page);
          const items = await response.json() as { name: string }[];
          branches.push(...items.map(item => item.name));
          if (!response.headers.get('link')?.includes('rel="next"')) break;
        }
        result = { branches, base: metadata.default_branch };
      } else {
        const { head, base } = input;
        if (!head || !base || head === base) throw new Error('Choose two different branches.');
        const existing = async () => {
          const source = selected.slug.split('/')[0] + ':' + head;
          const url = '/pulls?state=open&head=' + encodeURIComponent(source) + '&base=' + encodeURIComponent(base);
          return ((await (await api(url)).json()) as Pull[])[0]?.number;
        };
        if (input.action === 'compare' || input.action === 'generate' || input.action === 'audit') {
          const path = '/compare/' + encodeURIComponent(base) + '...' + encodeURIComponent(head) + '?per_page=100';
          const diff = await (await api(path)).json() as {
            merge_base_commit: { sha: string }; ahead_by: number; behind_by: number; files: PullFile[]; commits: { commit: { message: string } }[];
          };
          const files = diff.files.map(fileInfo);
          const commits = diff.commits.map(item => item.commit.message.split('\n')[0]);
          if (input.action === 'audit') {
            if (!files.some(file => file.patch)) throw new Error('No text changes are available for review.');
            try {
              const changes = files.filter(file => file.patch).map(file => file.filename + '\n' + file.patch).join('\n').slice(0, 24000);
              result = { audit: await this.analysis.reviewPullChanges(changes) };
            } catch {
              throw new Error('Copilot could not review the changes. Check your model access and retry.');
            }
          } else if (input.action === 'generate') {
            try {
              const context = JSON.stringify({ head, base, title: input.title, description: input.body,
                commits: commits.join('\n').slice(0, 4000), changes: JSON.stringify(files).slice(0, 16000) });
              result = { suggestion: await this.analysis.generatePullRequest(context) };
            } catch {
              throw new Error('Copilot could not generate a draft. Check model access or shorten your description.');
            }
          } else {
            result = { mergeBase: diff.merge_base_commit.sha, ahead: diff.ahead_by, behind: diff.behind_by, files, commits: commits.slice(0, 5), duplicate: await existing() };
          }
        } else if (input.action === 'create' && input.title.trim()) {
          const duplicate = await existing();
          if (duplicate) throw new Error('Pull request #' + duplicate + ' already exists. Refresh the list to view it.');
          const response = await api('/pulls', { title: input.title.trim(), body: input.body, draft: !!input.draft, head, base });
          const created = await response.json() as { number: number };
          const warning = await assign(api, created.number, input.options);
          result = { number: created.number, warning };
          this.refreshBadges();
        } else throw new Error('Enter a pull request title.');
      }
    } catch (error) {
      const fallback = input.action === 'manage' ? 'Could not confirm the action. Refresh the PR before retrying.'
        : input.action === 'create' ? 'Could not confirm whether the pull request was created. Check the list before trying again.' : 'Could not connect to GitHub.';
      result = { error: error instanceof Error && error.name === 'Error' ? error.message : fallback, offline: error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError') };
    } finally {
      this.reads.delete(request);
      this.pending.delete(controller);
    }
    if (request === 'native') {
      if (revision !== this.revision) return;
      if ('error' in result) void vscode.window.showErrorMessage(result.error);
      if ('viewed' in result && input.action === 'viewed') {
        vscode.window.setStatusBarMessage('Marked as viewed · ' + input.path, 2000);
        await this.send({ type: 'reviewThreadChanged', payload: { slug: repo.slug, number: input.number } });
      }
      return;
    }
    if (!controller.signal.aborted && revision === this.revision) await this.send({ type: 'githubComposeResult', payload: { request, result } });
  }

  private async list({ request, root, remote, page, state, pins, resolveOnly }: PayloadFor<'githubPulls'>) {
    if (this.disabled) return this.status();
    const revision = this.revision;
    const controller = new AbortController();
    this.pending.add(controller);
    this.reads.set(request, controller);
    const result: GitHubPage = { request, repositories: [], pulls: [], more: false };
    try {
      const session = await vscode.authentication.getSession('github', ['repo'], { silent: true });
      if (revision !== this.revision) return;
      if (!session || session.account.id !== this.account) return this.status(session);
      const repos = await repositories();
      result.repositories = repos;
      const normalize = (value: string) => process.platform === 'win32' ? value.replaceAll('\\', '/').toLowerCase() : value;
      const local = repos.filter(repo => normalize(repo.root) === normalize(root));
      const selected = local.find(repo => repo.remote === (remote ?? 'origin'))
        ?? (remote ? undefined : local[0]);
      result.selected = selected;
      if (selected && !resolveOnly && revision === this.revision) {
        if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid page');
        const response = await this.http.request(`https://api.github.com/repos/${selected.slug}/pulls?state=${state === 'open' ? 'open' : 'closed'}&sort=updated&direction=desc&per_page=30&page=${page}`, {
          headers: { Authorization: 'Bearer ' + session.accessToken, Accept: 'application/vnd.github+json' },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
          redirect: 'error'
        });
        if (!response.ok) {
          const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0'
            || response.headers.has('retry-after');
          result.limited = limited;
          result.transient = limited || response.status >= 500;
          result.error = limited ? 'GitHub API rate limit reached. Wait before trying again.'
            : response.status === 401 ? 'Your session expired. Disconnect and reconnect your account.'
            : [403, 404].includes(response.status) ? 'Repository not found or access denied.'
            : `GitHub unavailable (HTTP ${response.status}).`;
        } else {
          const pulls = await response.json() as Pull[];
          const favorites = pins?.[selected.slug];
          if (page === 1 && Array.isArray(favorites) && favorites.length) {
            const missing = [...new Set(favorites)].filter(n => Number.isSafeInteger(n) && n > 0 && !pulls.some(pr => pr.number === n));
            for (let i = 0; i < missing.length; i += 4) {
              controller.signal.throwIfAborted();
              await Promise.allSettled(missing.slice(i, i + 4).map(async n => {
                const pinned = await this.http.request('https://api.github.com/repos/' + selected.slug + '/pulls/' + n, {
                  headers: { Authorization: 'Bearer ' + session.accessToken }, redirect: 'error',
                  signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
                });
                if (!pinned.ok) return;
                const pr = await pinned.json() as Pull;
                if ((pr.state === 'open') === (state === 'open')) pulls.push(pr);
              }));
            }
          }
          result.more = !!response.headers.get('link')?.includes('rel="next"');
          result.pulls = pulls.filter(pr => state === 'open' || (state === 'merged' ? !!pr.merged_at : !pr.merged_at)).map(pr => ({
            state,
            node: pr.node_id, number: pr.number, title: pr.title, updated: pr.updated_at, draft: !!pr.draft,
            author: pr.user?.login ?? 'ghost', head: pr.head.ref, base: pr.base.ref,
            mine: String(pr.user?.id) === session.account.id,
            review: !!pr.requested_reviewers?.some(user => String(user.id) === session.account.id)
          }));
        }
      }
    } catch {
      result.transient = true;
      result.error = 'Could not reach GitHub. Check your network connection and repository access.';
    } finally {
      this.reads.delete(request);
      this.pending.delete(controller);
    }
    if (!controller.signal.aborted && revision === this.revision) await this.send({ type: 'githubPage', payload: result });
  }
}
