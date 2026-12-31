import { assertCommitHash } from '../../shared/gitInputValidation';

// Use the resolved tip from for-each-ref so a tag of the same name cannot change the walk.
export function focusedLogArgs(logArgs: string[], tip: string): string[] {
  return [...logArgs, '--first-parent', '--end-of-options', assertCommitHash(tip), '--'];
}
