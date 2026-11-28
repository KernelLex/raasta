import { ExternalLink, PanelRight } from "lucide-react";
import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { Button, buttonVariants } from "@/components/ui/button";
import { meSchema, type Me } from "@/lib/extension/contract";
import { api, ApiError, getToken, setToken } from "../../src/api";
import { detectAts } from "../../src/ats";
import { APP_URL, WORKDAY } from "../../src/config";
import { Connect } from "../../src/ui/connect";
import { mount } from "../../src/ui/mount";

const ATS_NAME = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workday: "Workday" } as const;

/** Popup (BUILD.md §12.3): connection status, whether this page is supported, and the way into the side panel. */
function Popup() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<{ id?: number; windowId?: number; url?: string } | null>(null);

  useEffect(() => {
    void browser.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ? { id: t.id, windowId: t.windowId, url: t.url } : null));
    void (async () => {
      if (!(await getToken())) return setMe(null);
      try {
        setMe(await api("me", meSchema));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) await setToken(null);
        setError(err instanceof ApiError ? err.message : "");
        setMe(null);
      }
    })();
  }, []);

  const ats = tab?.url ? detectAts(tab.url, WORKDAY) : null;

  return (
    <main className="flex w-80 flex-col gap-5 p-5">
      {me === undefined ? (
        <p className="text-meta text-muted-foreground">Checking…</p>
      ) : me === null ? (
        <>
          {error ? <p className="text-meta text-destructive">{error}</p> : null}
          <Connect onConnected={setMe} />
        </>
      ) : (
        <>
          <div>
            <p className="font-serif text-section font-medium">Raasta</p>
            <p className="text-meta text-muted-foreground">Connected{me.name ? ` as ${me.name}` : ""}</p>
          </div>
          <div className="rounded-card border border-border bg-card p-4">
            {ats ? (
              <>
                <p className="text-body">This is a {ATS_NAME[ats]} application page.</p>
                <p className="mt-1 text-meta text-muted-foreground">Open the side panel to fill it. You always click Submit yourself.</p>
              </>
            ) : (
              <>
                <p className="text-body">Nothing to fill on this page.</p>
                <p className="mt-1 text-meta text-muted-foreground">Open a job application on Greenhouse, Lever or Ashby. Raasta doesn&apos;t work on LinkedIn, Indeed, Naukri or Glassdoor.</p>
              </>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {ats && tab?.id !== undefined ? (
              <Button
                variant="primary"
                onClick={() => {
                  void browser.sidePanel.open({ tabId: tab.id! });
                  window.close();
                }}
              >
                <PanelRight className="stroke-[1.5]" /> Open side panel
              </Button>
            ) : null}
            <a href={`${APP_URL}/applications`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary" })}>
              Your applications <ExternalLink className="stroke-[1.5]" />
            </a>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await setToken(null);
                setMe(null);
              }}
            >
              Disconnect
            </Button>
          </div>
        </>
      )}
    </main>
  );
}

mount(<Popup />);
