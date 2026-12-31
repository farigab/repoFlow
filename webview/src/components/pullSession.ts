import type { PullResult, PullStats, GitHubPage, GitHubRemote, PullActivity, PullState } from '../../../src/shared/protocol';
import { vscode } from '../vscode';

type Pins = Record<string, number[]>;
type Details = Extract<PullResult, { details: unknown }>;
const detailCache = new Map<string, { time: number; result: Details }>();
export function recentDetail(key: string) {
    const value = detailCache.get(key);
    if (value && Date.now() - value.time < freshness) return value.result;
}
export function rememberDetail(key: string, result?: Details) {
    detailCache.delete(key);
    if (!result || result.details.mergeable === null && result.details.state === 'open') return;
    detailCache.set(key, { result, time: Date.now() });
    if (detailCache.size > 24) detailCache.delete(detailCache.keys().next().value!);
}
const stats = new Map<string, { time: number; value: PullStats }>();
const freshness = 30_000;

export function recentStats(node: string) {
    const entry = stats.get(node);
    return entry && Date.now() - entry.time < freshness ? entry.value : undefined;
}

export function rememberStats(node: string, value: PullStats) {
    stats.delete(node);
    stats.set(node, { time: Date.now(), value });
    if (stats.size > 300) stats.delete(stats.keys().next().value!);
}

export function forgetStats(node: string) { stats.delete(node); }

const cache = new Map<string, { page: GitHubPage; time: number }>();
export const pullActivity = new Map<string, PullActivity>();
export const activityKey = (slug: string, number: number) => slug + '#' + number;
const cacheKey = (root: string, remote: string | undefined, state: PullState) => JSON.stringify([root, remote, state]);
let owner: string | undefined;

export const reviewTabs = new Map<string, number>();
export const listPreferences = new Map<string, { state: 'open' | 'merged' | 'closed'; query: string; filter: number; page: number }>();

export function changeAccount(account?: string) {
    if (!account || owner !== account) {
        reviewTabs.clear();
        listPreferences.clear();
        detailCache.clear();
        stats.clear();
        cache.clear();
        pullActivity.clear();
    }
    owner = account;
}

export function favorites(account?: string): Pins {
    const state = vscode.getState<{ pinnedPulls?: Record<string, Pins> }>();
    return state?.pinnedPulls?.[account ?? ''] ?? {};
}

export function saveFavorites(account: string | undefined, pins: Pins) {
    if (!account) return;
    const state = vscode.getState<{ pinnedPulls?: Record<string, Pins> }>() ?? {};
    vscode.setState({ ...state, pinnedPulls: { ...state.pinnedPulls, [account]: pins } });
}

export function rememberPage(page: GitHubPage, state: PullState, root: string, remote?: string) {
    // A newly fetched list supersedes any older detail preview for that remote.
    if (page.selected) {
        for (const key of detailCache.keys()) if (key.startsWith(page.selected.slug + '#')) detailCache.delete(key);
    }
    const keys = new Set([cacheKey(root, remote, state)]);
    const repo = page.selected;
    if (repo) {
        keys.add(cacheKey(repo.root, repo.remote, state));
        const candidates = page.repositories.filter(item => item.root === repo.root);
        const primary = candidates.find(item => item.remote === 'origin') ?? candidates[0];
        if (primary?.remote === repo.remote) keys.add(cacheKey(repo.root, undefined, state));
    }
    for (const key of keys) {
        if (!repo || page.error) {
            cache.delete(key);
            continue;
        }
        cache.delete(key);
        cache.set(key, { page, time: Date.now() });
    }
    while (cache.size > 16) cache.delete(cache.keys().next().value!);
}

export function cachedPage(root: string, state: PullState, repo?: GitHubRemote, fresh = false) {
    const entry = cache.get(cacheKey(repo?.root ?? root, repo?.remote, state));
    if (!entry || Date.now() - entry.time > (fresh ? freshness : 300000) || (repo && entry.page.selected?.slug !== repo.slug)) return;
    return entry.page;
}

export function saveDraft(key: string, value?: unknown) {
    const state = vscode.getState<{ draftOwner?: string; pullDrafts?: Record<string, unknown> }>();
    if (!state?.draftOwner) return;
    const pullDrafts = { ...state.pullDrafts };
    if (value === undefined) delete pullDrafts[key];
    else pullDrafts[key] = value;
    vscode.setState({ ...state, pullDrafts });
    vscode.postMessage({ type: 'saveDraft', payload: { account: state.draftOwner, key, value } });
}
