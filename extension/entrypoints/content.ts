import { browser } from "wxt/browser";
import { defineContentScript } from "wxt/utils/define-content-script";
import { ATS_MATCHES, BLOCKED_HOST, BLOCKED_MATCHES, detectAts, readJob, WORKDAY_MATCHES } from "../src/ats";
import { WORKDAY } from "../src/config";
import { looksSubmitted } from "../src/confirm";
import { scanFields } from "../src/fields";
import { fillFields } from "../src/fill";
import { fromBase64, type ScanResult, type ToBackground, type ToContent } from "../src/messages";

/**
 * Runs on supported application pages only (BUILD.md §12.3). It reads the page and fills fields when the user
 * asks from the side panel. It never clicks Submit: it only watches for the user's own submit, then for the
 * confirmation page, so the tracker can be updated.
 */
export default defineContentScript({
  matches: [...ATS_MATCHES, ...(import.meta.env.WXT_WORKDAY === "true" ? WORKDAY_MATCHES : [])],
  excludeMatches: BLOCKED_MATCHES,
  runAt: "document_idle",
  allFrames: false,
  main() {
    if (BLOCKED_HOST.test(location.hostname)) return;
    const ats = detectAts(location.href, WORKDAY);
    if (!ats) return;
    document.documentElement.setAttribute("data-raasta", "ready");

    const send = (msg: ToBackground) => browser.runtime.sendMessage(msg).catch(() => {});

    browser.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
      const msg = raw as ToContent;
      if (msg?.type === "raasta:scan") {
        const result: ScanResult = { ats, url: location.href, job: readJob(document, ats), fields: scanFields(document) };
        sendResponse(result);
      } else if (msg?.type === "raasta:fill") {
        const file = (f?: { name: string; base64: string } | null) => (f ? new File([fromBase64(f.base64)], f.name, { type: "application/pdf" }) : null);
        sendResponse(fillFields(document, msg.values, { overwrite: msg.overwrite, resume: file(msg.resume), coverLetter: file(msg.coverLetter) }));
      }
      return false;
    });

    // The user's own submit (isTrusted: a real click/keypress, never one we dispatched).
    const SUBMIT_TEXT = /submit|send application|apply/i;
    document.addEventListener("submit", (e) => e.isTrusted && send({ type: "raasta:submitting" }), true);
    document.addEventListener(
      "click",
      (e) => {
        const b = (e.target as Element | null)?.closest?.('button, input[type="submit"]');
        if (!e.isTrusted || !b) return;
        const label = `${b.textContent ?? ""} ${(b as HTMLInputElement).value ?? ""} ${b.getAttribute("type") ?? ""}`;
        if (SUBMIT_TEXT.test(label)) send({ type: "raasta:submitting" });
      },
      true,
    );

    // Confirmation: on load (after a redirect) or when a single-page form swaps to a thank-you message.
    let reported = false;
    const check = () => {
      if (reported || !looksSubmitted(location.href, document)) return;
      reported = true;
      send({ type: "raasta:confirmed", url: location.href });
    };
    check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(check, 400);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    setTimeout(() => observer.disconnect(), 30 * 60_000);
  },
});
