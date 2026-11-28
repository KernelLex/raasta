import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { appliedOutput } from "@/lib/extension/contract";
import { api } from "../src/api";
import type { Broadcast, ToBackground } from "../src/messages";
import { clearTabState, getTabState, setTabState, shouldLog } from "../src/tab-state";

/**
 * Background worker: remembers which Raasta job/resume belongs to each tab, and logs the application once the
 * user has submitted the form themselves and the confirmation page appears (BUILD.md §12.3 step 5).
 */
export default defineBackground(() => {
  browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const msg = raw as ToBackground;
    void (async () => {
      if (msg.type === "raasta:context") {
        const prev = await getTabState(msg.tabId);
        await setTabState(msg.tabId, { ...prev, jobId: msg.jobId, versionId: msg.versionId });
        return sendResponse({ ok: true });
      }
      const tabId = sender.tab?.id;
      if (tabId === undefined) return sendResponse({ ok: false });
      const state = await getTabState(tabId);
      if (msg.type === "raasta:submitting") {
        if (state) await setTabState(tabId, { ...state, submittedAt: Date.now() });
        return sendResponse({ ok: true });
      }
      if (msg.type === "raasta:confirmed") {
        if (!shouldLog(state, Date.now())) return sendResponse({ ok: false });
        await setTabState(tabId, { ...state, loggedAt: Date.now() });
        try {
          const { applicationId } = await api("applied", appliedOutput, { jobId: state.jobId, versionId: state.versionId, url: msg.url });
          const note: Broadcast = { type: "raasta:logged", tabId, applicationId };
          browser.runtime.sendMessage(note).catch(() => {});
          sendResponse({ ok: true });
        } catch {
          await setTabState(tabId, { ...state, loggedAt: undefined });
          sendResponse({ ok: false });
        }
      }
    })();
    return true;
  });

  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === "complete") browser.runtime.sendMessage({ type: "raasta:page-changed", tabId } satisfies Broadcast).catch(() => {});
  });
  browser.tabs.onRemoved.addListener((tabId) => void clearTabState(tabId));
});
