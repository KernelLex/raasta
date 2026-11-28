// Test instrumentation shared by the ATS fixtures (page's main world). Records every submit event and
// submit-button click, whether a person (isTrusted) or a script did it, and what each field's own listeners saw.
window.__raasta = { submitEvents: 0, submitClicks: 0, untrusted: 0 };
function mark() {
  document.body.dataset.submitEvents = String(window.__raasta.submitEvents);
  document.body.dataset.submitClicks = String(window.__raasta.submitClicks);
  document.body.dataset.untrusted = String(window.__raasta.untrusted);
}
document.addEventListener(
  "submit",
  function (e) {
    window.__raasta.submitEvents++;
    if (!e.isTrusted) window.__raasta.untrusted++;
    mark();
  },
  true,
);
document.addEventListener(
  "click",
  function (e) {
    var b = e.target.closest && e.target.closest('button[type="submit"], [data-submit]');
    if (!b) return;
    window.__raasta.submitClicks++;
    if (!e.isTrusted) window.__raasta.untrusted++;
    mark();
  },
  true,
);
function seen(e) {
  var t = e.target;
  if (!t || !t.matches || !t.matches("input, textarea, select")) return;
  if (t.type === "file") t.dataset.seen = t.files && t.files[0] ? t.files[0].name + ":" + t.files[0].size : "";
  else if (t.type === "radio" || t.type === "checkbox") t.dataset.seen = String(t.checked);
  else t.dataset.seen = t.value;
}
document.addEventListener("input", seen, true);
document.addEventListener("change", seen, true);
var origSubmit = HTMLFormElement.prototype.submit;
HTMLFormElement.prototype.submit = function () {
  window.__raasta.untrusted++;
  mark();
  return origSubmit.call(this);
};
