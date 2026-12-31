import type { RequestFn } from './GitHubRequests';
import type { MergeMethod, PullCheck, PullState, PullComment, PullFile, PullOptions, PullStats } from '../../shared/protocol';

type Api = (path: string, body?: object) => Promise<Response>;

export async function pages<T>(api: Api, path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const response = await api(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page);
    items.push(...await response.json() as T[]);
    if (!response.headers.get('link')?.includes('rel="next"')) return items;
  }
}

export async function options(api: Api) {
  const unavailable: string[] = [];
  const load = async (path: string, key: 'login' | 'name') => {
    try {
      return (await pages<Record<string, string>>(api, '/' + path)).map(item => item[key]);
    } catch {
      unavailable.push(path);
      return [];
    }
  };
  const [reviewers, assignees, labels] = await Promise.all([
    load('collaborators', 'login'), load('assignees', 'login'), load('labels', 'name')
  ]);
  return { options: { reviewers, assignees, labels }, unavailable };
}

export async function assign(api: Api, number: number, choices: PullOptions) {
  const failed: string[] = [];
  for (const key of ['reviewers', 'assignees', 'labels'] as const) {
    if (!choices[key].length) continue;
    const path = key === 'reviewers' ? '/pulls/' + number + '/requested_reviewers' : '/issues/' + number + '/' + key;
    try {
      await api(path, { [key]: choices[key] });
    } catch {
      failed.push(key);
    }
  }
  return failed.length ? 'The PR was created, but GitHub could not apply: ' + failed.join(', ') + '.' : undefined;
}

export function fileInfo(file: PullFile): PullFile {
  const { filename, additions, deletions, status, patch } = file;
  return { sha: file.sha, previous_filename: file.previous_filename, filename, additions, deletions, status, patch: patch?.slice(0, 12000) };
}

export async function details(api: Api, number: number) {
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Invalid PR number.');
  const path = '/pulls/' + number;
  type Pull = { auto_merge?: unknown; changed_files: number; comments: number; review_comments: number; title: string; body: string | null; head: { sha: string; ref: string }; base: { ref: string; sha: string };
    state: 'open' | 'closed'; draft: boolean; merged: boolean; mergeable: boolean | null; mergeable_state: string };
  const [initial, settings] = await Promise.all([
    api(path).then(response => response.json() as Promise<Pull>),
    api('').then(response => response.json() as Promise<Record<string, boolean>>)
  ]);
  let pull = initial;
  for (let attempt = 0; attempt < 2 && pull.state === 'open' && pull.mergeable === null; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 700));
    const updated = await (await api(path)).json() as Pull;
    if (updated.head.sha !== initial.head.sha || updated.base.ref !== initial.base.ref) {
      throw new Error('Pull request changed while loading. Refresh to see the latest version.');
    }
    pull = updated;
  }
  const methods: MergeMethod[] = [];
  if (settings.allow_merge_commit !== false) methods.push('merge');
  if (settings.allow_squash_merge !== false) methods.push('squash');
  if (settings.allow_rebase_merge !== false) methods.push('rebase');
  const state: PullState = pull.merged ? 'merged' : pull.state;
  return { baseSha: pull.base.sha, methods, state, draft: pull.draft, sha: pull.head.sha, head: pull.head.ref, base: pull.base.ref,
    autoMerge: !!pull.auto_merge, allowAutoMerge: settings.allow_auto_merge, mergeable: pull.mergeable, mergeState: pull.mergeable_state, title: pull.title, body: pull.body ?? '', fileCount: pull.changed_files,
    commentCount: pull.comments + pull.review_comments };
}

export async function discussion(api: Api, number: number) {
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Invalid PR number.');
  const path = '/pulls/' + number;
  type Comment = { id: number; in_reply_to_id?: number; user?: { login: string }; body: string; created_at?: string; submitted_at?: string; path?: string };
  const [discussion, inline, reviews] = await Promise.all([
    pages<Comment>(api, '/issues/' + number + '/comments'),
    pages<Comment>(api, path + '/comments'),
    pages<Comment>(api, path + '/reviews')
  ]);
  const comments: PullComment[] = [...discussion, ...inline, ...reviews].filter(item => item.body).map(item => ({
    thread: item.path ? item.in_reply_to_id ?? item.id : undefined,
    author: item.user?.login ?? 'ghost', body: item.body, path: item.path, date: item.created_at ?? item.submitted_at ?? ''
  })).sort((a, b) => a.date.localeCompare(b.date));
  return { comments };
}

export async function pullFiles(api: Api, number: number, sha: string, baseSha: string, full = false) {
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Invalid PR number.');
  const path = '/pulls/' + number;
  const files = await pages<PullFile>(api, path + '/files');
  const current = await (await api(path)).json() as { head: { sha: string }; base: { sha: string } };
  if (current.head.sha !== sha || current.base.sha !== baseSha) throw new Error('Pull request changed. Refresh to review the latest version.');
  const hunks = new Map(files.map(file => [file.filename, file.patch?.match(/^@@ .*? @@/gm)?.join('\n') ?? '']));
  return { hunks, files: full ? files : files.map(fileInfo) };
}

export async function loadStats(nodes: string[], token: string, signal: AbortSignal, request: RequestFn = fetch) {
  const query = `query($ids:[ID!]!) {
    nodes(ids:$ids) { ... on PullRequest {
      id number comments { totalCount }
      files(first:100) { totalCount nodes { viewerViewedState } pageInfo { hasNextPage endCursor } }
      latestOpinionatedReviews(first:100) { nodes { state } }
      commits(last:1) { nodes { commit { statusCheckRollup { state } } } }
    } }
  }`;
  const response = await request('https://api.github.com/graphql', {
    method: 'POST', signal, redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { ids: nodes.slice(0, 30) } })
  });
  type Node = {
    id: string; number: number; comments: { totalCount: number };
    files?: { totalCount: number; nodes: { viewerViewedState: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
    latestOpinionatedReviews: { nodes: { state: string }[] };
    commits: { nodes: { commit: { statusCheckRollup?: { state: string } } }[] };
  };
  const result = await response.json() as { data?: { nodes: (Node | null)[] } };
  if (!response.ok || !result.data?.nodes) throw new Error('Could not load check and review status.');
  const stats: Record<number, PullStats> = {};
  for (const item of result.data.nodes) {
    if (!item) continue;
    let files = item.files;
    let viewed = 0;
    while (files) {
      viewed += files.nodes.filter(file => file.viewerViewedState === 'VIEWED').length;
      if (!files.pageInfo.hasNextPage) break;
      const next = await request('https://api.github.com/graphql', {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'query($id:ID!,$after:String!){node(id:$id){...on PullRequest{files(first:100,after:$after){totalCount nodes{viewerViewedState} pageInfo{hasNextPage endCursor}}}}}',
          variables: { id: item.id, after: files.pageInfo.endCursor }
        })
      });
      const page = await next.json() as { data?: { node?: Pick<Node, 'files'> } };
      files = page.data?.node?.files;
    }
    stats[item.number] = {
      ...(files && { viewed, total: files.totalCount }),
      checks: item.commits.nodes[0]?.commit.statusCheckRollup?.state ?? 'NONE',
      comments: item.comments.totalCount,
      approvals: item.latestOpinionatedReviews.nodes.filter(review => review.state === 'APPROVED').length
    };
  }
  return stats;
}

export async function checkDetails(api: Api, sha: string) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid commit.');
  const path = '/commits/' + sha;
  const checks: PullCheck[] = [];
  const results = await Promise.allSettled([
    (async () => {
      for (let page = 1; ; page++) {
        const response = await api(path + '/check-runs?per_page=100&page=' + page);
        const data = await response.json() as { check_runs: Array<{
          name: string; status: string; conclusion?: string; html_url?: string;
          output?: { title?: string; summary?: string; text?: string }
        }> };
        for (const run of data.check_runs) {
          const detail = [run.output?.title, run.output?.summary, run.output?.text].filter(Boolean).join('\n').slice(0, 5000);
          checks.push({ name: run.name, state: run.conclusion ?? run.status, detail, url: run.html_url });
        }
        if (!response.headers.get('link')?.includes('rel="next"')) break;
      }
    })(),
    (async () => {
      const statuses = await pages<{ context: string; state: string; description?: string; target_url?: string }>(api, path + '/statuses');
      const seen = new Set<string>();
      for (const status of statuses) {
        if (seen.has(status.context)) continue;
        seen.add(status.context);
        checks.push({ name: status.context, state: status.state, detail: status.description ?? '', url: status.target_url });
      }
    })()
  ]);
  return { checks, incomplete: results.some(item => item.status === 'rejected') };
}
