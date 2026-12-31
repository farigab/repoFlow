export interface GitRemotePort {
  checkoutPullRequest(root: string, remote: string, number: number, sha: string): Promise<string>;
  fetch(repoRoot: string, options?: { quiet?: boolean }): Promise<boolean | void>;
  pull(repoRoot: string): Promise<void>;
  push(repoRoot: string): Promise<void>;
  pushWithLease(repoRoot: string): Promise<void>;
}
