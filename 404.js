// Zeigt die angefragte Adresse (nur als Text). Englische Fassung, wenn die Adresse unter /en/ lag. Ohne JavaScript bleibt alles deutsch.
document.getElementById("addr").textContent = location.pathname;
if (/^\/en(\/|$)/.test(location.pathname)) {
  document.documentElement.lang = "en";
  document.title = "404 · Pin not connected · Stefan Paun";
  for (const el of document.querySelectorAll("[data-en]")) {
    if (el.hasAttribute("aria-label")) el.setAttribute("aria-label", el.dataset.en);
    else el.textContent = el.dataset.en;
  }
  document.querySelector(".brand").href = "/en/";
  for (const a of document.querySelectorAll('.topband a[href^="/#"]')) a.href = "/en/" + a.getAttribute("href").slice(1);
  const lang = document.getElementById("tb-lang");
  if (lang) { lang.href = "/"; lang.hreflang = "de"; lang.lang = "de"; lang.firstChild.textContent = "DE"; lang.lastChild.textContent = " – Deutsche Version"; }
  document.querySelector(".btn-p").href = "/en/";
  document.querySelector(".btn-s").href = "/en/#projekte";
  document.getElementById("f-imp").href = "/en/legal-notice.html";
  document.getElementById("f-ds").href = "/en/privacy.html";
}
