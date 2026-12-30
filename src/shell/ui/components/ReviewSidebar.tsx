import { useState } from "react";
import { PullRequest, FileDiff, AIReview, SuggestedFix } from "../../../core/domain/types";
import { SettingsView } from "../../../core/domain/settings";
import { PULL_REQUEST_WRITES_ENABLED } from "../../ipc/bxApi";
import { bx, errorText } from "../bxApi";
import { FixCard } from "./FixCard";
import { MergePanel } from "./MergePanel";

export interface ReviewSidebarProps {
  sidebarDock: "left" | "right";
  activePR: PullRequest | null;
  diffs: FileDiff[];
  aiReview: AIReview | null;
  generatingReview: boolean;
  applyingFix: boolean;
  handleGenerateReview: () => void;
  handleApplyFix: (filePath: string, searchBlock: string, replaceBlock: string, commitMessage: string) => void;
  handleBulkApply?: (fixes: SuggestedFix[]) => void;
  handleUpdateFix?: (updatedFix: SuggestedFix) => void;
  actionError: string | null;
  settings: SettingsView | null;
  onSettings: (settings: SettingsView) => void;
  openSettings: () => void;
}

export function ReviewSidebar({
  sidebarDock,
  activePR,
  diffs,
  aiReview,
  generatingReview,
  applyingFix,
  handleGenerateReview,
  handleApplyFix,
  handleBulkApply,
  handleUpdateFix,
  actionError,
  settings,
  onSettings,
  openSettings,
}: ReviewSidebarProps) {
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [askToAllow, setAskToAllow] = useState(false);
  const [allowError, setAllowError] = useState<string | null>(null);
  const model = settings?.model ?? null;

  const startReview = () => {
    if (!model) openSettings();
    else if (!settings?.reviewsAllowed) setAskToAllow(true);
    else handleGenerateReview();
  };

  const allowAndReview = async () => {
    try {
      onSettings(await bx().allowReviews());
      setAskToAllow(false);
      handleGenerateReview();
    } catch (err) {
      setAllowError(errorText(err));
    }
  };

  // Group fixes by file path
  const fixesByFile = aiReview?.suggestedFixes?.reduce((acc, fix) => {
    if (!acc[fix.filePath]) acc[fix.filePath] = [];
    acc[fix.filePath].push(fix);
    return acc;
  }, {} as Record<string, SuggestedFix[]>) || {};

  const filePaths = Object.keys(fixesByFile);
  const pendingFixes = aiReview?.suggestedFixes?.filter(f => f.status !== "APPLIED") || [];

  return (
    <div
      className={`w-[350px] flex-shrink-0 bg-card flex flex-col p-4 ${
        sidebarDock === "left" ? "order-4 border-l border-border" : "order-2 border-r border-border"
      }`}
    >
      <div className="text-[14px] font-semibold mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2 flex-wrap">
           <span className="tracking-tight text-[11px]">AI Review</span>
           {aiReview?.provider && aiReview?.model ? (
             <span
               className="bg-primary text-primary-foreground text-[10px] px-1.5 py-0.5 rounded-md font-mono font-bold leading-none flex items-center h-[18px]"
               title={aiReview.routingReason ?? ''}
             >
               {aiReview.provider}/{aiReview.model}
               {aiReview.tier ? ` · ${aiReview.tier}` : ''}
             </span>
           ) : (
             <span className="bg-muted text-muted-foreground text-[10px] px-1.5 py-0.5 rounded-md font-mono font-bold leading-none flex items-center h-[18px]">
               {model ? model.model : "No model chosen"}
             </span>
           )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col gap-4">
        <div className="bg-background border border-border rounded-md p-3">
          <div className="text-[10px] text-muted-foreground font-mono uppercase mb-2 tracking-[0.05em]">
            Analysis Scope
          </div>
          <div className="text-[13px] leading-[1.4] mb-1 text-foreground">
            Scanning <span className="font-mono text-primary-foreground">{diffs.length}</span> file(s).
          </div>
          {activePR && (
            <div className="text-[11px] text-muted-foreground">
              For <span className="font-mono">#{activePR.id}</span>
            </div>
          )}
        </div>

        {generatingReview && (
          <div className="p-4 text-center text-muted-foreground text-[11px] font-mono animate-pulse">
            Generating Review...
          </div>
        )}

        {aiReview && !generatingReview && (
          <div className="flex flex-col gap-4">
            {PULL_REQUEST_WRITES_ENABLED && filePaths.length > 0 && (
              <div className="flex justify-between items-center bg-background border border-border p-2 rounded-md">
                 <span className="text-[11px] font-mono text-foreground font-semibold">
                   {pendingFixes.length} Pending Fixes
                 </span>
                 <button
                    onClick={() => handleBulkApply && handleBulkApply(pendingFixes)}
                    disabled={applyingFix || pendingFixes.length === 0}
                    className="bg-primary text-primary-foreground font-bold hover:opacity-80 px-2 py-1 text-[10px] rounded-sm disabled:opacity-50 transition-opacity"
                 >
                    {applyingFix ? "Applying..." : "Bulk Apply Pending"}
                 </button>
              </div>
            )}
             
            {filePaths.map(filePath => (
              <div key={filePath} className="bg-background border border-border rounded-md flex flex-col">
                 <div className="p-2 border-b border-border/50 bg-secondary/50">
                    <span className="text-[11px] font-mono text-foreground font-bold break-all">
                       {filePath}
                    </span>
                 </div>
                 <div className="p-2 flex flex-col gap-3">
                    {fixesByFile[filePath].map((fix, idx) => (
                       <FixCard 
                         key={idx}
                         repoId={activePR?.repositoryId || ""}
                         sourceBranch={activePR?.sourceBranch || ""}
                         fix={fix}
                         applyingFix={applyingFix}
                         onApplyFix={handleApplyFix}
                         onUpdateFix={handleUpdateFix || (() => {})}
                       />
                    ))}
                 </div>
              </div>
            ))}

            <div className={`bg-background border border-border rounded-md flex flex-col ${aiReview.status === "approved" ? "border-primary/50" : "border-destructive/50"}`}>
               <button 
                  onClick={() => setProvenanceOpen(!provenanceOpen)}
                  className="p-3 flex justify-between items-center focus:outline-none w-full text-left"
               >
                 <span className="text-[11px] font-mono uppercase tracking-[0.05em] font-bold text-muted-foreground">
                   Review Provenance
                 </span>
                 <span className={aiReview.status === "approved" ? "text-primary text-[10px] font-bold" : "text-destructive text-[10px] font-bold uppercase"}>
                   {aiReview.status} {provenanceOpen ? '▼' : '▶'}
                 </span>
               </button>
               {provenanceOpen && (
                 <div className="p-3 border-t border-border/50 text-[12px] leading-[1.5] text-foreground whitespace-pre-wrap font-mono overflow-auto max-h-[300px]">
                   {aiReview.comments}
                 </div>
               )}
            </div>
          </div>
        )}

        {!aiReview && !generatingReview && diffs.length > 0 && (
          <div className="bg-background border border-border rounded-md p-3">
            <div className="text-[10px] text-muted-foreground font-mono uppercase mb-2 tracking-[0.05em]">
              Ready for Review
            </div>
            <div className="text-[13px] leading-[1.4] mb-3 text-foreground">
              {model
                ? `Click below for a review by ${model.model} (${settings?.reviewDestination}).`
                : "Choose a model in Settings to review this pull request."}
            </div>
          </div>
        )}
      </div>

      <div className="mt-auto pt-4 border-t border-border mt-4 flex flex-col gap-4">
        {actionError && (
          <div role="alert" className="border border-destructive rounded-md p-3 text-[12px] break-words">
            {actionError}
          </div>
        )}
        {askToAllow && model && (
          <div className="border border-primary rounded-md p-3 text-[12px] flex flex-col gap-3">
            <span>
              This sends code from <b>{settings?.project}</b> to <b>{settings?.reviewDestination}</b>. Bx remembers your
              answer for this project and provider.
            </span>
            {allowError && <span role="alert">{allowError}</span>}
            <div className="flex gap-2">
              <button onClick={allowAndReview} className="bg-primary text-primary-foreground rounded-sm px-3 py-1 font-semibold">
                Allow and review
              </button>
              <button onClick={() => setAskToAllow(false)} className="border border-border rounded-sm px-3 py-1">
                Cancel
              </button>
            </div>
          </div>
        )}
        {!PULL_REQUEST_WRITES_ENABLED && (
          <div className="text-[11px] text-muted-foreground">
            Voting, applying fixes and merging are turned off in this version.
          </div>
        )}
        <button
          onClick={startReview}
          className="w-full bg-primary hover:bg-primary text-primary-foreground hover:text-foreground border border-accent hover:border-border py-2.5 px-4 rounded-md font-semibold text-[13px] transition-colors text-center disabled:opacity-50 disabled:bg-card disabled:text-muted-foreground disabled:border-border"
          disabled={!activePR || diffs.length === 0 || generatingReview}
        >
          {generatingReview ? "Reviewing..." : model ? "Submit AI Review" : "Choose a model"}
        </button>

        {PULL_REQUEST_WRITES_ENABLED && activePR && aiReview && !generatingReview && (
           <MergePanel
              repoId={activePR.repositoryId}
              prId={activePR.id}
              prTitle={activePR.title}
              hasPendingFixes={pendingFixes.length > 0}
              onCompleteMerge={() => {
                  alert("Pull Request Successfully Completed!");
              }}
           />
        )}
      </div>
    </div>
  );
}
