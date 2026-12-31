export interface MergePreview {
  source: string;
  incoming: string;
  head: string;
  target: string;
  tree: string;
  commits: number;
  fastForward: boolean;
  dirty: boolean;
  conflicted: boolean;
  files: { path: string; status: string; conflict: boolean }[];
}
