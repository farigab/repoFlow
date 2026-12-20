export interface RebasePlanValidationItem {
  hash: string;
  action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge';
  message?: string;
}

export interface RebasePlanValidationCommit {
  hash: string;
  parentHashes: string[];
}

export function validateRebasePlan(
  plan: RebasePlanValidationItem[],
  commits: RebasePlanValidationCommit[]
): string | undefined {
  if (plan.length === 0) return 'The rebase plan has no commits.';
  const allowedActions = new Set(['pick', 'squash', 'fixup', 'reword', 'edit', 'drop', 'merge']);
  if (plan.some((item) => !allowedActions.has(item.action))) return 'The plan contains an unsupported rebase action.';
  if (new Set(plan.map((item) => item.hash)).size !== plan.length) return 'A commit appears more than once in the rebase plan.';
  if (plan.length !== commits.length || plan.some((item) => !commits.some((commit) => commit.hash === item.hash))) {
    return 'The plan no longer matches the commits loaded from this branch. Reload it before continuing.';
  }

  const firstKept = plan.find((item) => item.action !== 'drop');
  if (!firstKept) return 'Keep at least one commit in the resulting history.';
  if (firstKept.action === 'squash' || firstKept.action === 'fixup') return 'The first kept commit cannot be squashed or fixed up; choose Keep, Reword, Edit, or Merge.';

  const commitByHash = new Map(commits.map((commit) => [commit.hash, commit]));
  let hasKeptPrevious = false;
  const preservesMerge = plan.some((item) => item.action === 'merge');
  for (const item of plan) {
    const isMergeCommit = (commitByHash.get(item.hash)?.parentHashes.length ?? 0) > 1;
    if (item.action === 'merge' && !isMergeCommit) return `“${item.hash.slice(0, 8)}” is not a merge commit and cannot use Merge.`;
    if (isMergeCommit && item.action !== 'merge' && item.action !== 'drop') {
      return `Merge commit “${item.hash.slice(0, 8)}” must be preserved with Merge or removed with Drop.`;
    }
    if (item.action === 'drop') continue;
    if (item.action === 'reword' && !item.message?.trim()) return `Enter a new message for commit “${item.hash.slice(0, 8)}”.`;
    if (item.action === 'squash' || item.action === 'fixup') {
      if (preservesMerge) return 'Squash and Fixup cannot be combined with a preserved merge commit.';
      if (!hasKeptPrevious) return `Commit “${item.hash.slice(0, 8)}” needs an earlier kept commit for ${item.action === 'squash' ? 'Squash' : 'Fixup'}.`;
      continue;
    }
    hasKeptPrevious = true;
  }
  return undefined;
}
