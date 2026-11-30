"use client";

import { KeyRound } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createExtensionTokenAction, revokeExtensionTokenAction } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { formatDate } from "@/lib/format/date";

export type TokenRow = { id: string; label: string; createdAt: string; lastUsedAt: string | null };

const day = (iso: string) => formatDate(iso, { day: "numeric", month: "short", year: "numeric" });

/** Extension tokens (BUILD.md §12.3): generate (shown once), see when each was last used, revoke. */
export function ExtensionTokens({ tokens }: { tokens: TokenRow[] }) {
  const [fresh, setFresh] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const create = () =>
    start(async () => {
      const res = await createExtensionTokenAction("Chrome");
      if (!res.ok) {
        toast(res.error);
        return;
      }
      setFresh(res.token);
    });

  return (
    <div className="flex flex-col gap-4">
      {fresh ? (
        <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-5">
          <p className="text-meta text-muted-foreground">Paste this into the Raasta extension. It&apos;s shown only once.</p>
          <div className="flex items-center gap-2">
            <code data-testid="extension-token" className="min-w-0 flex-1 truncate rounded-control bg-muted px-3 py-2 font-mono text-meta">{fresh}</code>
            <CopyButton text={fresh} />
          </div>
        </div>
      ) : null}

      {tokens.length ? (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {tokens.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div className="min-w-0">
                <p className="text-body">{t.label}</p>
                <p className="text-meta text-muted-foreground">
                  Created {day(t.createdAt)} · {t.lastUsedAt ? `last used ${day(t.lastUsedAt)}` : "not used yet"}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => start(() => revokeExtensionTokenAction(t.id))} disabled={pending}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <Button variant="secondary" className="self-start" onClick={create} disabled={pending}>
        <KeyRound /> Generate extension token
      </Button>
    </div>
  );
}
