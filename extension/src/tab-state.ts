import { browser } from "wxt/browser";

/**
 * Per-tab application state, kept in chrome.storage.session (survives the service worker sleeping, cleared
 * when the browser closes). Holds ids only.
 */
export type TabState = { jobId: string; versionId: string | null; submittedAt?: number; loggedAt?: number };

const key = (tabId: number) => `tab:${tabId}`;

export async function getTabState(tabId: number): Promise<TabState | null> {
  const v = (await browser.storage.session.get(key(tabId)))[key(tabId)];
  return v && typeof v === "object" ? (v as TabState) : null;
}

export const setTabState = (tabId: number, state: TabState) => browser.storage.session.set({ [key(tabId)]: state });
export const clearTabState = (tabId: number) => browser.storage.session.remove(key(tabId));

/** A confirmation only counts if the user clicked submit in this tab within the last 30 minutes. */
export const SUBMIT_WINDOW_MS = 30 * 60_000;

export function shouldLog(state: TabState | null, now: number): state is TabState {
  return Boolean(state && state.submittedAt && now - state.submittedAt <= SUBMIT_WINDOW_MS && !state.loggedAt);
}
