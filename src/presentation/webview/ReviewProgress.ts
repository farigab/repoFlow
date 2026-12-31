import type { RequestFn } from './GitHubRequests';
import type { PullAction, PullResult, ReviewThread } from '../../shared/protocol';

type Request = Extract<PullAction, { action: 'progress' | 'viewed' }>;
type Connection<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
type Thread = Omit<ReviewThread, 'comments'> & { isResolved: boolean; comments: Connection<ReviewThread['comments'][number]> };
interface Review {
  id: string; headRefOid: string;
  files: Connection<{ path: string; viewerViewedState: string }>;
  reviewThreads: Connection<Thread>;
}

export async function reviewProgress(slug: string, input: Request, token: string, signal: AbortSignal, request: RequestFn = fetch): Promise<PullResult> {
  const [owner, name] = slug.split('/');
  async function graphql<T>(query: string, variables: object): Promise<T> {
    const response = await request('https://api.github.com/graphql', {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables })
    });
    const json = await response.json() as { data?: T; errors?: unknown[] };
    if (!response.ok || !json.data || json.errors?.length) throw new Error('Could not sync review progress. Check GitHub access and retry.');
    return json.data;
  }
  async function read(fields: string, cursor: string | null = null) {
    const data = await graphql<{ repository: { pullRequest: Review } }>(
      `query($owner:String!, $name:String!, $number:Int!${fields ? ', $cursor:String' : ''}) {
        repository(owner:$owner,name:$name) { pullRequest(number:$number) { id headRefOid ${fields} } }
      }`, { owner, name, number: input.number, cursor });
    const pull = data.repository?.pullRequest;
    if (!pull || pull.headRefOid !== input.head) throw new Error('The pull request changed. Refresh before reviewing.');
    return pull;
  }
  if (input.action === 'viewed') {
    const pull = await read('');
    const operation = input.viewed ? 'markFileAsViewed' : 'unmarkFileAsViewed';
    await graphql(`mutation($id:ID!, $path:String!) {
      ${operation}(input:{pullRequestId:$id,path:$path}) { clientMutationId }
    }`, { id: pull.id, path: input.path });
    return { viewed: input.viewed, path: input.path };
  }
  async function collect<T>(load: (cursor: string | null) => Promise<Connection<T>>) {
    const items: T[] = [];
    let cursor: string | null = null;
    for (;;) {
      const page: Connection<T> = await load(cursor);
      items.push(...page.nodes);
      if (!page.pageInfo.hasNextPage) return items;
      cursor = page.pageInfo.endCursor;
    }
  }
  const [files, threads] = await Promise.all([
    collect(async cursor => (await read('files(first:100,after:$cursor){nodes{path viewerViewedState} pageInfo{hasNextPage endCursor}}', cursor)).files),
    collect(async cursor => (await read(`reviewThreads(first:50,after:$cursor){
      nodes{id path line diffSide isOutdated isResolved comments(first:20){nodes{databaseId body author{login}} pageInfo{hasNextPage endCursor}}}
      pageInfo{hasNextPage endCursor}
    }`, cursor)).reviewThreads)
  ]);
  const pending = threads.filter(thread => !thread.isResolved);
  for (const thread of pending) {
    let page = thread.comments;
    while (page.pageInfo.hasNextPage) {
      const data = await graphql<{ node: { comments: Thread['comments'] } }>(
        `query($id:ID!, $cursor:String!) {
          node(id:$id) { ... on PullRequestReviewThread {
            comments(first:100,after:$cursor) { nodes{databaseId body author{login}} pageInfo{hasNextPage endCursor} }
          } }
        }`, { id: thread.id, cursor: page.pageInfo.endCursor });
      page = data.node.comments;
      thread.comments.nodes.push(...page.nodes);
    }
  }
  return { progress: {
    viewed: files.filter(file => file.viewerViewedState === 'VIEWED').map(file => file.path),
    threads: pending.map(thread => ({ ...thread, comments: thread.comments.nodes }))
  } };
}
