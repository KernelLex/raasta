import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { extensionTokenSchema, meSchema, type Me } from "@/lib/extension/contract";
import { api, ApiError, setToken } from "../api";
import { APP_URL } from "../config";

/** Paste the token from Raasta → Settings (BUILD.md §12.3). The token is checked before it's kept. */
export function Connect({ onConnected }: { onConnected: (me: Me) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    const parsed = extensionTokenSchema.safeParse(value);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "That doesn't look like a token.");
    setBusy(true);
    setError("");
    await setToken(parsed.data);
    try {
      onConnected(await api("me", meSchema));
    } catch (err) {
      await setToken(null);
      setError(err instanceof ApiError ? err.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-serif text-section font-medium">Connect Raasta</h1>
        <p className="mt-1 text-meta text-muted-foreground">
          In Raasta, open{" "}
          <a href={`${APP_URL}/settings#extension`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            Settings → Chrome extension
          </a>
          , generate a token and paste it here.
        </p>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <label htmlFor="token" className="text-meta font-medium">
          Extension token
        </label>
        <Input id="token" value={value} onChange={(e) => setValue(e.target.value)} placeholder="rst_…" autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} />
        {error ? <p className="text-meta text-destructive">{error}</p> : null}
        <Button type="submit" variant="primary" disabled={busy || !value.trim()}>
          {busy ? "Connecting…" : "Connect"}
        </Button>
      </form>
    </div>
  );
}
