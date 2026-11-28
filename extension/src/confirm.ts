/**
 * Did the application go through? (BUILD.md §12.3 step 5). Checked after the USER clicked submit on the page:
 * a confirmation URL, or confirmation text once the application form is gone.
 */
const CONFIRM_URL = /\/(confirmation|thanks|thank-you|thankyou|success|submitted)(\/|$|\?)|application[-_]?(submitted|received|confirmation)/i;
const CONFIRM_TEXT =
  /thank(s| you) for (applying|your application|submitting|your interest)|application (has been |was )?(successfully )?(submitted|received)|we(’|')ve received your application|your application is (in|on its way)/i;

export function looksSubmitted(href: string, doc: Document): boolean {
  let path = "";
  try {
    const u = new URL(href);
    path = `${u.pathname}${u.search}`;
  } catch {
    return false;
  }
  if (CONFIRM_URL.test(path)) return true;
  const formStillThere = Boolean(doc.querySelector('input[type="file"], input[type="email"], textarea'));
  const text = (doc.body?.textContent ?? "").replace(/\s+/g, " ").slice(0, 8000);
  return !formStillThere && CONFIRM_TEXT.test(text);
}
