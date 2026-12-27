// Finds, filters and orders the cards that are already on the page. Without this script they simply stand there.
const list = document.getElementById("shapes"), cards = [...list.children], form = document.getElementById("find"), said = document.getElementById("count");
const [q, sector, order] = ["q", "sector", "order"].map((id) => document.getElementById(id));
const all = document.getElementById("all"), FEW = 24;
let few = true; // a phone need not scroll past 136 cards to reach the end of the page
const flat = (s) => s.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'").trim(); // a phone types a curved apostrophe
function show() {
  const words = flat(q.value).split(/\s+/).filter(Boolean);
  const by = { steady: (a, b) => a.dataset.spread - b.dataset.spread, wild: (a, b) => b.dataset.spread - a.dataset.spread }[order.value];
  list.replaceChildren(...(by ? [...cards].sort(by) : cards));
  let n = 0;
  for (const c of cards) { c.hidden = !(words.every((w) => flat(c.dataset.k).includes(w)) && (!sector.value || c.dataset.sector === sector.value)); n += !c.hidden; }
  const cut = few && !words.length && !sector.value;
  if (cut) for (const c of [...list.children].slice(FEW)) c.hidden = true;
  all.hidden = !cut;
  said.textContent = n ? said.dataset.some.replace("{n}", n) : said.dataset.none;
}
form.hidden = false;
all.addEventListener("click", () => { const next = list.children[FEW]; few = false; show(); next.tabIndex = -1; next.focus(); });
form.addEventListener("input", show);
form.addEventListener("submit", (e) => e.preventDefault());
show(); // a browser that goes back keeps what was typed
