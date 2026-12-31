export type ConflictOperation = 'merging' | 'rebasing' | 'cherry-picking' | 'reverting' | 'unknown';

export interface ConflictFileContext {
  filePath: string;
  operation: ConflictOperation;
  currentBranch?: string;
  operationCommit?: {
    hash: string;
    subject: string;
    reference?: string;
  };
  base?: string;
  ours?: string;
  theirs?: string;
}

export interface ConflictFileResolutionSuggestion {
  filePath: string;
  action: 'write' | 'delete';
  summary: string;
  resolvedContent: string;
  checks: string[];
}

export interface ConflictResolutionSuggestion {
  files: ConflictFileResolutionSuggestion[];
  modelLabel: string;
}
