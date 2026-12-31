import type { CommitSummary, GraphRow } from '../../core/models';

interface LaneState {
  nextLane: number;
  byCommit: Map<string, number>;
  available: number[];
}

function takeLane(state: LaneState): number {
  const reusable = state.available.shift();
  if (reusable !== undefined) {
    return reusable;
  }

  const lane = state.nextLane;
  state.nextLane += 1;
  return lane;
}

function releaseLane(state: LaneState, lane: number): void {
  if (!state.available.includes(lane)) {
    state.available.push(lane);
    state.available.sort((left, right) => left - right);
  }
}

function emptyState(): LaneState {
  return {
    nextLane: 0,
    byCommit: new Map<string, number>(),
    available: []
  };
}

export function buildGraphRows(commits: CommitSummary[]) {
  return new GraphLayout().update(commits);
}

export class GraphLayout {
  private state = emptyState();
  private previous: GraphRow[] = [];
  private width = 0;

  update(commits: CommitSummary[]) {
    // Decorations and dirty flags can change without affecting graph topology.
    // A linear chain prepended to the first commit leaves the same lane
    // state after that commit. Reuse its suffix, including across page limits.
    const offset = this.previous.length ? commits.findIndex(c => c.hash === this.previous[0].commit.hash) : 0;
    const reuse = offset >= 0 && commits.every((commit, index) => {
      if (index < offset) return commit.parentHashes.length === 1 && commit.parentHashes[0] === commits[index + 1].hash;
      const old = this.previous[index - offset]?.commit;
      return !old || (old.hash === commit.hash && old.parentHashes.length === commit.parentHashes.length
        && old.parentHashes.every((hash, i) => hash === commit.parentHashes[i]));
    });
    const rows: GraphRow[] = [];
    if (reuse) {
      for (let row = 0; row < offset; row++) {
        rows.push({ row, lane: 0, commit: commits[row], connections: [{ lane: 0, parentHash: commits[row + 1].hash }] });
      }
      for (const old of this.previous) {
        const row = rows.length;
        if (row === commits.length) break;
        rows.push({ ...old, row, commit: commits[row] });
      }
      if (rows.length < offset + this.previous.length) {
        // Keep the original cursor for a later page. Never include hidden lanes in the viewport width.
        let maxLane = 0;
        for (const row of rows) {
          maxLane = Math.max(maxLane, row.lane);
          for (const edge of row.connections) maxLane = Math.max(maxLane, edge.lane);
        }
        return { rows, maxLane };
      }
    } else {
      this.state = emptyState();
    }
    const state = this.state;
    let maxLane = reuse ? this.width : 0;
    for (let rowIndex = rows.length; rowIndex < commits.length; rowIndex++) {
      const commit = commits[rowIndex];
      const existingLane = state.byCommit.get(commit.hash);
      const lane = existingLane ?? takeLane(state);

      state.byCommit.delete(commit.hash);

      const connections = commit.parentHashes.map((parentHash, parentIndex) => {
        let parentLane = state.byCommit.get(parentHash);

        if (parentLane === undefined) {
          parentLane = parentIndex === 0 ? lane : takeLane(state);
          state.byCommit.set(parentHash, parentLane);
        }

        maxLane = Math.max(maxLane, parentLane);

        return {
          parentHash,
          lane: parentLane
        };
      });

      if (commit.parentHashes.length === 0) {
        releaseLane(state, lane);
      } else {
        const firstParentLane = connections[0]?.lane;
        if (firstParentLane !== lane) {
          releaseLane(state, lane);
        }
      }

      rows.push({
        row: rowIndex,
        lane,
        connections,
        commit
      });

      maxLane = Math.max(maxLane, lane);
    }
    this.previous = rows;
    this.width = maxLane;
    return { rows, maxLane };
  }
}
