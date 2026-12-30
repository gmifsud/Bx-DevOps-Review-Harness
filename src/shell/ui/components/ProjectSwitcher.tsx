import { useEffect, useState } from "react";
import { DevOpsProject, SettingsView } from "../../../core/domain/settings";
import { bx, errorText } from "../bxApi";

interface ProjectSwitcherProps {
  settings: SettingsView | null;
  onSettings: (settings: SettingsView) => void;
}

export function ProjectSwitcher({ settings, onSettings }: ProjectSwitcherProps) {
  const [projects, setProjects] = useState<DevOpsProject[]>([]);
  const [error, setError] = useState<string | null>(null);
  const connectionRevision = settings?.connectionRevision;
  const signedIn = settings?.savedSecrets.azureDevOpsToken ?? false;

  useEffect(() => {
    let current = true;
    async function loadProjects() {
      setProjects([]);
      setError(null);
      if (!signedIn) return;
      try {
        const found = await bx().listProjects();
        if (current) setProjects(found);
      } catch (err) {
        if (current) setError(errorText(err));
      }
    }
    loadProjects();
    return () => {
      current = false;
    };
  }, [connectionRevision, signedIn]);

  if (!settings) return null;
  const saved = settings.project;
  const names = projects.map((p) => p.name);
  if (saved && !names.includes(saved)) names.unshift(saved);

  return (
    <div className="p-3 border-b border-border">
      <select
        aria-label="Project"
        value={saved}
        disabled={!signedIn}
        onChange={(e) => {
          setError(null);
          bx().chooseProject(e.target.value).then(onSettings).catch((err) => setError(errorText(err)));
        }}
        className="w-full bg-background border border-border rounded-sm py-1 px-2 text-[12px] text-foreground"
      >
        <option value="" disabled>
          {signedIn ? "Choose a project" : "Sign in under Settings first"}
        </option>
        {names.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {error && (
        <div role="alert" className="mt-2 text-[11px] break-words">
          {error}
        </div>
      )}
    </div>
  );
}
