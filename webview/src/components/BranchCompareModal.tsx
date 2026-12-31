import { useReadError, ViewState } from './ViewState';
import { CompareSkeleton } from './DialogSkeletons';
import { useEffect, useMemo, useState } from 'react';
import type { BranchCompareFile, BranchCompareResult, DiffRequest, GraphSnapshot } from '../../../src/core/models';
import { vscode } from '../vscode';
import { BranchPair } from './BranchPair';
import { RepoDialog } from './RepoDialog';

interface BranchCompareModalProps {
  pair?: [string, string];
  snapshot: GraphSnapshot;
  result: BranchCompareResult | null;
  onClose: () => void;
}

function formatFileStatus(status: string): string {
  switch (status) {
    case 'A': return 'Added';
    case 'D': return 'Deleted';
    case 'M': return 'Modified';
    case 'R': return 'Renamed';
    case 'C': return 'Copied';
    default: return status;
  }
}

export function BranchCompareModal({ pair, snapshot, result, onClose }: BranchCompareModalProps) {
  const localBranches = useMemo(() => snapshot.branches.filter(branch => !branch.remote), [snapshot.branches]);
  const refs = useMemo(() => [...localBranches, ...snapshot.branches.filter(branch => branch.remote)], [snapshot.branches, localBranches]);
  const currentBranch = snapshot.localChanges.currentBranch ?? localBranches[0]?.shortName ?? '';
  const defaultBase = localBranches.find((branch) => branch.shortName === 'main' || branch.shortName === 'master')?.shortName ?? currentBranch;
  const fallbackTarget = refs.find((branch) => branch.shortName !== defaultBase)?.shortName ?? '';
  const defaultTarget = currentBranch === defaultBase ? fallbackTarget : currentBranch;

  const [baseRef, setBaseRef] = useState(pair?.[0] ?? defaultBase);
  const [targetRef, setTargetRef] = useState(pair?.[1] ?? defaultTarget);
  const [pendingCompare, setPendingCompare] = useState<{ baseRef: string; targetRef: string } | null>(null);

  const read = useReadError('compareBranches', snapshot.repoRoot, JSON.stringify([baseRef, targetRef]));
  const matchingResult = result?.baseRef === baseRef && result.targetRef === targetRef ? result : null;
  const isComparing = pendingCompare?.baseRef === baseRef && pendingCompare.targetRef === targetRef && matchingResult == null;

  useEffect(() => {
    if (matchingResult) {
      setPendingCompare(null);
    }
  }, [matchingResult]);

  const handleCompare = () => {
    if (!baseRef || !targetRef || baseRef === targetRef) return;
    read.reset();
    setPendingCompare({ baseRef, targetRef });
    vscode.postMessage({ type: 'compareBranches', payload: { repoRoot: snapshot.repoRoot, baseRef, targetRef } });
  };

  useEffect(() => { if (pair) handleCompare(); }, [pair]);

  const handleOpenChangedFileDiff = (file: BranchCompareFile) => {
    const request: DiffRequest = {
      repoRoot: snapshot.repoRoot,
      commitHash: targetRef,
      parentHash: baseRef,
      filePath: file.path,
      originalPath: file.originalPath
    };

    vscode.postMessage({ type: 'openDiff', payload: request });
  };

  return (
    <RepoDialog
      title={pair ? "Compare commits" : "Branch divergence"}
      context="Repository tools"
      onClose={onClose}
      onCancel={null}
      action={
        <button type="button" className="dialog-primary" disabled={!baseRef || !targetRef || baseRef === targetRef || isComparing} onClick={handleCompare}>
          {isComparing ? 'Comparing…' : 'Compare'}
        </button>
      }
    >
      {pair ? <p><code>{baseRef.slice(0, 8)}</code> → <code>{targetRef.slice(0, 8)}</code></p> : <BranchPair
        compare
        branches={refs}
        source={baseRef}
        target={targetRef}
        onSourceChange={setBaseRef}
        onTargetChange={setTargetRef}
      />}
      {isComparing && (read.error ? <ViewState error message={read.error} action={handleCompare} /> : <CompareSkeleton />)}
      {matchingResult ? (
        <section className="dialog-section compare-result">
          <h3 className="dialog-caption">Result</h3>
          <div className="compare-metrics" aria-label="Branch comparison summary">
            <div className="compare-metric">
              <span className="compare-metric__value">{matchingResult.ahead}</span>
              <span className="compare-metric__label">ahead</span>
            </div>
            <div className="compare-metric">
              <span className="compare-metric__value">{matchingResult.behind}</span>
              <span className="compare-metric__label">behind</span>
            </div>
            <div className="compare-metric">
              <span className="compare-metric__value">{matchingResult.files.length}</span>
              <span className="compare-metric__label">files</span>
            </div>
          </div>
          <p className="compare-summary"><code>{pair ? targetRef.slice(0, 8) : matchingResult.targetRef}</code> compared with <code>{pair ? baseRef.slice(0, 8) : matchingResult.baseRef}</code></p>
          <div className="compare-columns">
            <div>
              <h4>Only in target ({matchingResult.commitsAhead.length})</h4>
              <div className="compare-list">
                {matchingResult.commitsAhead.length > 0
                  ? matchingResult.commitsAhead.map((commit) => (
                    <div className="compare-list__item" key={`ahead-${commit.hash}`}>
                      <code>{commit.shortHash}</code>
                      <span>{commit.subject}</span>
                    </div>
                  ))
                  : <ViewState message="No commits only in target." />}
              </div>
            </div>
            <div>
              <h4>Only in base ({matchingResult.commitsBehind.length})</h4>
              <div className="compare-list">
                {matchingResult.commitsBehind.length > 0
                  ? matchingResult.commitsBehind.map((commit) => (
                    <div className="compare-list__item" key={`behind-${commit.hash}`}>
                      <code>{commit.shortHash}</code>
                      <span>{commit.subject}</span>
                    </div>
                  ))
                  : <ViewState message="No commits only in base." />}
              </div>
            </div>
          </div>
          <div>
            <h4>Changed files</h4>
            <div className="compare-list">
              {matchingResult.files.length > 0
                ? matchingResult.files.map((file) => (
                  <button
                    type="button"
                    className="compare-file"
                    key={`${file.status}-${file.path}`}
                    onClick={() => handleOpenChangedFileDiff(file)}
                    title={`Open native diff for ${file.originalPath ? `${file.originalPath} -> ${file.path}` : file.path}`}
                  >
                    <span className="dialog-tag">{formatFileStatus(file.status)}</span>
                    <span className="compare-file__path" title={file.originalPath ? `${file.originalPath} -> ${file.path}` : file.path}>
                      {file.originalPath ? `${file.originalPath} -> ${file.path}` : file.path}
                    </span>
                    <span className="compare-file__stats">+{file.additions} / -{file.deletions}</span>
                  </button>
                ))
                : <ViewState message="No file differences." />}
            </div>
          </div>
        </section>
      ) : null}
    </RepoDialog>
  );
}
