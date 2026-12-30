import { FormEvent, ReactNode, useState } from "react";
import { SecretKey, SettingsView, TestMessageResult } from "../../../core/domain/settings";
import { PROVIDER_IDS, ProviderId } from "../../../core/domain/types";
import { bx, errorText } from "../bxApi";

interface SettingsFormProps {
  settings: SettingsView;
  onSettings: (settings: SettingsView) => void;
}

const PROVIDERS: Record<ProviderId, { name: string; secret: SecretKey }> = {
  anthropic: { name: "Anthropic", secret: "anthropicApiKey" },
  google: { name: "Google AI", secret: "googleApiKey" },
  openrouter: { name: "OpenRouter", secret: "openrouterApiKey" },
  "openai-compatible": { name: "Local or other server", secret: "openAiCompatibleApiKey" },
};

const INPUT =
  "w-full bg-background border border-border rounded-sm py-1.5 px-2 text-[12px] text-foreground placeholder:text-muted-foreground";
const BUTTON = "border border-border rounded-sm px-3 py-1.5 text-[12px] hover:bg-accent disabled:opacity-50";
const PRIMARY = "bg-primary text-primary-foreground rounded-sm px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50";

/** Runs one action at a time and shows how it ended. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await action(), failed: false });
    } catch (err) {
      setMessage({ text: errorText(err), failed: true });
    } finally {
      setBusy(false);
    }
  };
  const status = message && (
    <p role={message.failed ? "alert" : "status"} className={`text-[12px] break-words ${message.failed ? "font-semibold" : ""}`}>
      {message.failed ? "Failed: " : ""}
      {message.text}
    </p>
  );
  return { busy, run, status };
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-[11px] text-muted-foreground font-mono uppercase mb-3 tracking-[0.05em]">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-[12px]">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function ConnectionForm({ settings, onSettings }: SettingsFormProps) {
  const [organisationUrl, setOrganisationUrl] = useState(settings.organisationUrl);
  const [token, setToken] = useState("");
  const { busy, run, status } = useAction();
  const saved = settings.savedSecrets.azureDevOpsToken;

  const save = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const next = await bx().saveConnection({ organisationUrl, token });
      setToken("");
      setOrganisationUrl(next.organisationUrl);
      onSettings(next);
      if (!next.savedSecrets.azureDevOpsToken) return "Saved. This organisation needs its own token.";
      const projects = await bx().listProjects();
      return `Signed in. ${projects.length} project${projects.length === 1 ? "" : "s"} found.`;
    });
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <Field label="Organisation address">
        <input
          className={INPUT}
          value={organisationUrl}
          onChange={(e) => setOrganisationUrl(e.target.value)}
          placeholder="https://dev.azure.com/your-organisation"
        />
      </Field>
      <Field label="Personal access token, for this organisation only">
        <input
          className={INPUT}
          type="password"
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={saved ? "Saved. Enter a new one to replace it." : "Not saved yet"}
        />
      </Field>
      <div className="flex gap-2">
        <button className={PRIMARY} disabled={busy}>
          Save and test
        </button>
        {saved && (
          <button
            type="button"
            className={BUTTON}
            disabled={busy}
            onClick={() =>
              run(async () => {
                onSettings(await bx().removeSecret("azureDevOpsToken"));
                return "Token removed.";
              })
            }
          >
            Remove token
          </button>
        )}
      </div>
      {status}
    </form>
  );
}

export function ModelForm({ settings, onSettings }: SettingsFormProps) {
  const [provider, setProvider] = useState<ProviderId>(settings.model?.provider ?? "anthropic");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(settings.openAiCompatibleBaseUrl);
  const [model, setModel] = useState(settings.model?.model ?? "");
  const [models, setModels] = useState<string[]>([]);
  const { busy, run, status } = useAction();

  const { secret } = PROVIDERS[provider];
  const keySaved = settings.savedSecrets[secret];
  const isServer = provider === "openai-compatible";
  const ready = settings.enabledProviders.includes(provider);

  const changeProvider = (next: ProviderId) => {
    setProvider(next);
    setApiKey("");
    setModels([]);
    setModel(settings.model?.provider === next ? settings.model.model : "");
  };

  const saveProvider = () =>
    run(async () => {
      const next = await bx().saveProvider({ provider, apiKey, ...(isServer ? { baseUrl } : {}) });
      setApiKey("");
      onSettings(next);
      const found = await bx().listModels(provider);
      setModels(found);
      return `Connected. ${found.length} model${found.length === 1 ? "" : "s"} available.`;
    });

  const describe = ({ reply, servedBy }: TestMessageResult) => `${servedBy} answered: ${reply}`;

  return (
    <div className="flex flex-col gap-3">
      <Field label="Provider">
        <select className={INPUT} value={provider} onChange={(e) => changeProvider(e.target.value as ProviderId)}>
          {PROVIDER_IDS.map((id) => (
            <option key={id} value={id}>
              {PROVIDERS[id].name}
              {settings.enabledProviders.includes(id) ? " (set up)" : ""}
            </option>
          ))}
        </select>
      </Field>
      {isServer && (
        <Field label="Server address. Ollama uses port 11434 and LM Studio 1234 unless you changed it.">
          <input
            className={INPUT}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://localhost:11434/v1"
          />
        </Field>
      )}
      <Field label={isServer ? "Key, only if the server needs one" : "Key"}>
        <input
          className={INPUT}
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={keySaved ? "Saved. Enter a new one to replace it." : "Not saved yet"}
        />
      </Field>
      <div className="flex gap-2">
        <button className={ready ? BUTTON : PRIMARY} disabled={busy} onClick={saveProvider}>
          {ready ? "Save and list models" : "Connect"}
        </button>
        {keySaved && (
          <button
            className={BUTTON}
            disabled={busy}
            onClick={() =>
              run(async () => {
                onSettings(await bx().removeSecret(secret));
                return "Key removed.";
              })
            }
          >
            Remove key
          </button>
        )}
      </div>
      <Field label="Model. Choose from the list or type its name.">
        <input
          className={INPUT}
          list="bx-models"
          value={model}
          disabled={!ready}
          onChange={(e) => setModel(e.target.value)}
          placeholder={ready ? "Model name" : "Connect the provider first"}
        />
        <datalist id="bx-models">
          {models.map((id) => (
            <option key={id} value={id} />
          ))}
        </datalist>
      </Field>
      <div className="flex gap-2">
        <button
          className={PRIMARY}
          disabled={busy || !ready || !model.trim()}
          onClick={() =>
            run(async () => {
              onSettings(await bx().chooseModel({ provider, model }));
              return `${model.trim()} will do your reviews.`;
            })
          }
        >
          Use this model
        </button>
        <button
          className={BUTTON}
          disabled={busy || !ready || !model.trim()}
          onClick={() => run(async () => describe(await bx().testModel({ provider, model: model.trim() })))}
        >
          Send a test message
        </button>
      </div>
      <p className="text-[12px] text-muted-foreground">
        In use: {settings.model ? `${settings.model.model} (${PROVIDERS[settings.model.provider].name})` : "none"}. Bx
        never switches to another model by itself.
      </p>
      {busy && <p className="text-[12px]">Working...</p>}
      {status}
    </div>
  );
}
