/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from "react";
import { THEMES, AppTheme } from "./themes";
import { PullRequest, FileDiff, AIReview } from "../../core/domain/types";
import { Sidebar } from "./components/Sidebar";
import { DiffViewer } from "./components/DiffViewer";
import { ReviewSidebar } from "./components/ReviewSidebar";
import { ConfigModal } from "./components/ConfigModal";
import { SettingsView } from "../../core/domain/settings";
import { bx, errorText } from "./bxApi";

export default function App() {
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [activePR, setActivePR] = useState<PullRequest | null>(null);
  const activePRRef = useRef<PullRequest | null>(null);
  useEffect(() => {
    activePRRef.current = activePR;
  }, [activePR]);
  const [diffs, setDiffs] = useState<FileDiff[]>([]);
  const [loadingPrs, setLoadingPrs] = useState(false);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [currentTheme, setCurrentTheme] = useState<AppTheme>(THEMES[0]);
  const [aiReview, setAiReview] = useState<AIReview | null>(null);
  const [generatingReview, setGeneratingReview] = useState(false);

  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [sidebarDock, setSidebarDock] = useState<"left" | "right">("left");
  const [isDragging, setIsDragging] = useState(false);
  const [prStatuses, setPrStatuses] = useState<Record<number, "approved" | "rejected">>({});

  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set());
  const [disregardedFiles, setDisregardedFiles] = useState<Set<string>>(new Set());
  const [diffSearchQuery, setDiffSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"unified" | "split">("unified");

  const [applyingFix, setApplyingFix] = useState(false);

  const filteredDiffs = diffs.filter((fileDiff) => {
    if (diffSearchQuery.trim() === "") return true;
    const q = diffSearchQuery.toLowerCase();
    if (fileDiff.filePath.toLowerCase().includes(q)) return true;
    return fileDiff.patch?.hunks?.some((h: any) => h.lines.some((l: string) => l.toLowerCase().includes(q)));
  });

  const handleGenerateReview = async () => {
    if (!activePR || filteredDiffs.length === 0) return;
    try {
      setGeneratingReview(true);
      setActionError(null);
      const diffsForAI = filteredDiffs.map(d => ({ ...d, isDisregarded: disregardedFiles.has(d.filePath) }));
      const review = await bx().generateAIReview(activePR.repositoryId, activePR.sourceBranch, diffsForAI);
      if (activePRRef.current === activePR) setAiReview(review);
    } catch (err: any) {
      setActionError(errorText(err));
    } finally {
      setGeneratingReview(false);
    }
  };

  const handleApplyFix = async (filePath: string, searchBlock: string, replaceBlock: string, commitMessage: string) => {
    if (!activePR) return;
    try {
      setApplyingFix(true);
      await bx().applyFix(activePR.repositoryId, activePR.sourceBranch, filePath, searchBlock, replaceBlock, commitMessage);
      
      setAiReview((prev) => {
          if (!prev) return prev;
          return {
              ...prev,
              suggestedFixes: prev.suggestedFixes?.map(f => {
                  if (f.filePath === filePath && f.searchBlock === searchBlock) {
                      return { ...f, status: "APPLIED" };
                  }
                  return f;
              })
          };
      });
    } catch (err: any) {
      setActionError(errorText(err));
    } finally {
      setApplyingFix(false);
    }
  };

  const handleUpdateFix = (updatedFix: any) => {
    setAiReview((prev) => {
       if (!prev) return prev;
       return {
          ...prev,
          suggestedFixes: prev.suggestedFixes?.map(f => {
              if (f.filePath === updatedFix.filePath && f.searchBlock === updatedFix.searchBlock) {
                  return updatedFix;
              }
              return f;
          })
       };
    });
  };

  const handleBulkApply = async (fixes: any[]) => {
    if (!activePR || fixes.length === 0) return;
    try {
      setApplyingFix(true);
      await bx().applyFixBatch(activePR.repositoryId, activePR.sourceBranch, fixes);
      
      setAiReview((prev) => {
          if (!prev) return prev;
          return {
              ...prev,
              suggestedFixes: prev.suggestedFixes?.map(f => {
                  if (fixes.some(fix => fix.filePath === f.filePath && fix.searchBlock === f.searchBlock)) {
                      return { ...f, status: "APPLIED" };
                  }
                  return f;
              })
          };
      });
    } catch (err: any) {
      setActionError(errorText(err));
    } finally {
      setApplyingFix(false);
    }
  };

  const toggleCollapse = (filePath: string) => {
    setCollapsedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const toggleDisregard = (filePath: string) => {
    setDisregardedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      if (sidebarDock === "left") {
        setSidebarWidth(Math.max(200, Math.min(e.clientX, 800)));
      } else {
        setSidebarWidth(Math.max(200, Math.min(document.body.clientWidth - e.clientX, 800)));
      }
    };
    const handleMouseUp = () => setIsDragging(false);

    if (isDragging) {
      document.body.style.cursor = "col-resize";
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    } else {
      document.body.style.cursor = "";
    }

    return () => {
      document.body.style.cursor = "";
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, sidebarDock]);

  useEffect(() => {
    const root = document.documentElement;
    THEMES.forEach((t) => root.classList.remove(t.className));
    root.classList.add(currentTheme.className);
    root.classList.add("dark");
  }, [currentTheme]);

  useEffect(() => {
    Promise.resolve()
      .then(() => bx().getSettings())
      .then((loaded) => {
        setSettings(loaded);
        if (!loaded.savedSecrets.azureDevOpsToken) setShowConfig(true);
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  const connectionRevision = settings?.connectionRevision;
  const project = settings?.project ?? "";
  const signedIn = settings?.savedSecrets.azureDevOpsToken ?? false;

  // An answer for a project or pull request that is no longer selected is dropped.
  useEffect(() => {
    let current = true;
    async function loadPrs() {
      setPrs([]);
      setActivePR(null);
      setError(null);
      if (!project || !signedIn) return;
      setLoadingPrs(true);
      try {
        const activePrs = await bx().getPullRequests();
        if (!current) return;
        setPrs(activePrs);
        setActivePR(activePrs[0] ?? null);
      } catch (err) {
        if (current) setError(errorText(err));
      } finally {
        if (current) setLoadingPrs(false);
      }
    }
    loadPrs();
    return () => {
      current = false;
      setLoadingPrs(false);
    };
  }, [connectionRevision, project, signedIn]);

  useEffect(() => {
    let current = true;
    async function loadDiff() {
      setDiffs([]);
      setAiReview(null);
      setActionError(null);
      if (!activePR) return;
      setLoadingDiff(true);
      try {
        const fileChanges = await bx().getDiffs(activePR.repositoryId, activePR.id);
        if (current) setDiffs(fileChanges);
      } catch (err) {
        if (current) setActionError(errorText(err));
      } finally {
        if (current) setLoadingDiff(false);
      }
    }
    loadDiff();
    return () => {
      current = false;
      setLoadingDiff(false);
    };
  }, [activePR]);

  return (
    <div className="flex h-screen w-screen bg-background text-foreground font-sans selection:bg-primary selection:text-foreground text-[13px] overflow-hidden">
      <Sidebar
        sidebarWidth={sidebarWidth}
        sidebarDock={sidebarDock}
        setSidebarDock={setSidebarDock}
        prs={prs}
        loadingPrs={loadingPrs}
        error={error}
        activePR={activePR}
        setActivePR={setActivePR}
        prStatuses={prStatuses}
        setPrStatuses={setPrStatuses}
        setShowConfig={setShowConfig}
        settings={settings}
        onSettings={setSettings}
      />

      <div
        className={`w-1 bg-transparent hover:bg-primary cursor-col-resize flex-shrink-0 relative z-20 ${
          sidebarDock === "left" ? "order-2 -ml-1" : "order-3 -mr-1"
        }`}
        onMouseDown={() => setIsDragging(true)}
      >
        <div className="absolute inset-y-0 -inset-x-2"></div>
      </div>

      <DiffViewer
        sidebarDock={sidebarDock}
        activePR={activePR}
        prsCount={prs.length}
        loadingPrs={loadingPrs}
        error={error}
        loadingDiff={loadingDiff}
        filteredDiffs={filteredDiffs}
        diffSearchQuery={diffSearchQuery}
        setDiffSearchQuery={setDiffSearchQuery}
        viewMode={viewMode}
        setViewMode={setViewMode}
        collapsedFiles={collapsedFiles}
        toggleCollapse={toggleCollapse}
        disregardedFiles={disregardedFiles}
        toggleDisregard={toggleDisregard}
      />

      <ReviewSidebar
        sidebarDock={sidebarDock}
        activePR={activePR}
        diffs={filteredDiffs}
        aiReview={aiReview}
        generatingReview={generatingReview}
        applyingFix={applyingFix}
        handleGenerateReview={handleGenerateReview}
        handleApplyFix={handleApplyFix}
        handleBulkApply={handleBulkApply}
        handleUpdateFix={handleUpdateFix}
        actionError={actionError}
        settings={settings}
        onSettings={setSettings}
        openSettings={() => setShowConfig(true)}
      />

      <ConfigModal
        showConfig={showConfig}
        setShowConfig={setShowConfig}
        currentTheme={currentTheme}
        setCurrentTheme={setCurrentTheme}
        settings={settings}
        onSettings={setSettings}
      />
    </div>
  );
}
