export async function cleanupCandidates(git: (...args: string[]) => Promise<string>) {
  const merged = new Set((await git('for-each-ref', '--merged=HEAD', '--format=%(refname)', 'refs/heads')).split('\n'));
  const refs = await git('for-each-ref', '--format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(upstream)%00%(upstream:track,nobracket)%00%(worktreepath)', 'refs/heads');
  return refs.split('\n').flatMap(line => {
    const [ref, hash, date, upstream, tracking, worktree] = line.split('\0');
    const label = ref?.slice(11);
    if (!label || worktree || /^(main|master|develop|trunk|production)$/i.test(label)) return [];
    const safe = merged.has(ref);
    const flags = [safe && 'Merged into HEAD', Date.now() - Number(date) * 1000 > 90 * 86400000 && 'Inactive 90+ days',
      !upstream ? 'No upstream' : tracking === 'gone' && 'Upstream gone'].filter(Boolean);
    return flags.length ? [{ label, hash, safe, description: flags.join(' · '), detail: safe ? 'Eligible for local deletion' : 'Inspect only · not merged into HEAD' }] : [];
  });
}
