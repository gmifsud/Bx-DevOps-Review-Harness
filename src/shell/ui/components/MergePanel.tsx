import { useState, useEffect } from "react";
import { PolicyStatus, MergeStrategy } from "../../../core/domain/types";

interface MergePanelProps {
  repoId: string;
  prId: number;
  prTitle: string;
  hasPendingFixes: boolean;
  onCompleteMerge: () => void;
}

export function MergePanel({ repoId, prId, prTitle, hasPendingFixes, onCompleteMerge }: MergePanelProps) {
  const [policyStatus, setPolicyStatus] = useState<PolicyStatus | null>(null);
  const [loadingPolicies, setLoadingPolicies] = useState(true);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [mergeStrategy, setMergeStrategy] = useState<MergeStrategy>("squash");
  const [deleteSourceBranch, setDeleteSourceBranch] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const fetchPolicies = async () => {
      setLoadingPolicies(true);
      try {
        const result = await (window as any).electronAPI.getPrPolicies(repoId, prId);
        if (active) setPolicyStatus(result);
      } catch (err: any) {
        console.error("Failed to load policies", err);
      } finally {
        if (active) setLoadingPolicies(false);
      }
    };
    fetchPolicies();
    const interval = setInterval(fetchPolicies, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [repoId, prId]);

  const policiesPassing = policyStatus?.overallStatus === "passing";
  const noConflicts = !(policyStatus?.hasMergeConflicts ?? false);
  const canMerge = policiesPassing && noConflicts && !hasPendingFixes;
  const confirmationMatches = confirmText.trim() === prTitle.trim();

  const handleMergeClick = async () => {
    if (!confirmationMatches) return;
    setSubmitting(true);
    setMergeError(null);
    try {
      await (window as any).electronAPI.completePr(
        repoId,
        prId,
        prTitle,
        {
          mergeStrategy,
          deleteSourceBranch,
          transitionWorkItems: false,
        },
        {
          engineerDisplayName: "Local Engineer",
          timestampUtc: new Date().toISOString(),
          typedConfirmation: confirmText,
        }
      );
      setShowConfirmModal(false);
      setConfirmText("");
      onCompleteMerge();
    } catch (error: any) {
      setMergeError(error.message ?? "Unknown merge failure.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-card border-t border-border p-4 flex flex-col gap-3 mt-auto">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold text-foreground">Merge Readiness</span>
        {loadingPolicies && !policyStatus ? (
          <span className="text-[10px] text-muted-foreground">Checking policies...</span>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex justify-between items-center text-[10px] font-mono">
              <span className={!hasPendingFixes ? "text-green-500" : "text-yellow-500"}>AI Fixes</span>
              <span>{!hasPendingFixes ? "Resolved" : "Pending"}</span>
            </div>
            <div className="flex justify-between items-center text-[10px] font-mono">
              <span className={noConflicts ? "text-green-500" : "text-destructive"}>Merge Conflicts</span>
              <span>{noConflicts ? "None" : "Present"}</span>
            </div>
            <div className="flex justify-between items-center text-[10px] font-mono">
              <span
                className={
                  policiesPassing
                    ? "text-green-500"
                    : policyStatus?.overallStatus === "pending"
                    ? "text-yellow-500"
                    : "text-destructive"
                }
              >
                Policies
              </span>
              <span>{policyStatus?.overallStatus ?? "unknown"}</span>
            </div>
            {policyStatus?.results.map((p, idx) => (
              <div
                key={idx}
                className={`text-[9px] ml-2 truncate ${
                  p.status === "rejected" || p.status === "broken"
                    ? "text-destructive"
                    : p.status === "queued" || p.status === "running"
                    ? "text-yellow-500"
                    : "text-muted-foreground"
                }`}
                title={`${p.policyName}: ${p.status}${p.isBlocking ? " (blocking)" : ""}`}
              >
                - {p.policyName}: {p.status}
                {p.isBlocking ? " *" : ""}
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        disabled={!canMerge}
        onClick={() => setShowConfirmModal(true)}
        className={`w-full py-2 text-[12px] font-bold rounded-sm transition-colors ${
          canMerge
            ? "bg-primary text-primary-foreground hover:opacity-90"
            : "bg-muted text-muted-foreground cursor-not-allowed"
        }`}
      >
        Complete Pull Request
      </button>

      {showConfirmModal && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="bg-card border border-border p-6 rounded-md shadow-lg max-w-md w-full flex flex-col gap-4">
            <h3 className="text-lg font-bold">Confirm Merge</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              You are about to vote Approved and complete this pull request. Type the PR title verbatim to confirm.
            </p>

            <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
              Merge Strategy
            </label>
            <select
              value={mergeStrategy}
              onChange={(e) => setMergeStrategy(e.target.value as MergeStrategy)}
              className="bg-background border border-border p-2 rounded-sm text-sm font-mono text-foreground focus:outline-none focus:border-primary"
            >
              <option value="squash">Squash</option>
              <option value="rebase">Rebase</option>
              <option value="rebaseMerge">Rebase &amp; Merge</option>
              <option value="noFastForward">No Fast-Forward</option>
            </select>

            <label className="flex items-center gap-2 text-[11px] text-foreground">
              <input
                type="checkbox"
                checked={deleteSourceBranch}
                onChange={(e) => setDeleteSourceBranch(e.target.checked)}
              />
              Delete source branch after completion
            </label>

            <label className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
              Type the PR title to confirm
            </label>
            <div className="text-[11px] font-mono text-muted-foreground bg-background/50 px-2 py-1 rounded-sm border border-border break-words">
              {prTitle}
            </div>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="bg-background border border-border p-2 rounded-sm text-sm font-mono text-foreground focus:outline-none focus:border-primary"
              placeholder="Paste / type the PR title"
              autoFocus
            />

            {mergeError && (
              <div className="text-xs text-destructive bg-destructive/10 p-2 rounded-sm border border-destructive/20 break-words">
                {mergeError}
              </div>
            )}
            <div className="flex gap-2 justify-end mt-2">
              <button
                onClick={() => {
                  setShowConfirmModal(false);
                  setConfirmText("");
                  setMergeError(null);
                }}
                className="px-4 py-2 border border-border bg-background text-sm font-semibold rounded-sm hover:bg-muted"
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                onClick={handleMergeClick}
                disabled={!confirmationMatches || submitting}
                className="px-4 py-2 bg-primary text-primary-foreground text-sm font-semibold rounded-sm hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? "Merging..." : "Confirm Merge"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
