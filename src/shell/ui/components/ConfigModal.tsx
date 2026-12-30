import { X } from "lucide-react";
import { SettingsView } from "../../../core/domain/settings";
import { THEMES, AppTheme } from "../themes";
import { ConnectionForm, ModelForm, Section } from "./SettingsForms";

export interface ConfigModalProps {
  showConfig: boolean;
  setShowConfig: (show: boolean) => void;
  currentTheme: AppTheme;
  setCurrentTheme: (theme: AppTheme) => void;
  settings: SettingsView | null;
  onSettings: (settings: SettingsView) => void;
}

export function ConfigModal({
  showConfig,
  setShowConfig,
  currentTheme,
  setCurrentTheme,
  settings,
  onSettings,
}: ConfigModalProps) {
  if (!showConfig) return null;

  return (
    <div className="fixed inset-0 bg-background/80 flex items-center justify-center z-50">
      <div className="bg-card border border-border w-[520px] max-h-[90vh] flex flex-col">
        <div className="p-4 border-b border-border flex justify-between items-center bg-background">
          <h2 className="text-[13px] font-semibold text-foreground tracking-tight">Settings</h2>
          <button aria-label="Close" onClick={() => setShowConfig(false)} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 flex flex-col gap-8 overflow-y-auto">
          {settings && (
            <>
              <Section title="Azure DevOps">
                <ConnectionForm settings={settings} onSettings={onSettings} />
              </Section>
              <Section title="AI model">
                <ModelForm settings={settings} onSettings={onSettings} />
              </Section>
            </>
          )}
          <Section title="Appearance">
          <div className="space-y-2">
            {THEMES.map((theme) => (
              <button
                key={theme.name}
                onClick={() => setCurrentTheme(theme)}
                className={`w-full text-left p-3 border rounded-md transition-colors flex justify-between items-center ${
                  currentTheme.name === theme.name
                    ? "border-primary text-primary-foreground bg-primary"
                    : "border-border text-foreground bg-background hover:bg-accent"
                }`}
              >
                <span>{theme.name}</span>
                <div className="flex gap-1">
                  <div className="w-4 h-4 rounded-full border border-border bg-background"></div>
                  <div className="w-4 h-4 rounded-full border border-border bg-primary"></div>
                  <div className="w-4 h-4 rounded-full border border-border bg-card"></div>
                </div>
              </button>
            ))}
          </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
