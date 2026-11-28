const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

test("the ranking explanation is plain content and does not need a disclosure", () => {
  const page = readFileSync("index.html", "utf8");
  const explanation = page.match(/<section\b[^>]*aria-labelledby="ranking-help-title"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(explanation);
  assert.match(explanation[1], /<h2 id="ranking-help-title">How the ranking works<\/h2>/);
  assert.match(explanation[1], /without drowning out votes and discussion/);
  assert.doesNotMatch(page, /<details\b/);
});

async function loadSite(sessionStorage) {
  const page = readFileSync("index.html", "utf8");
  const readButtons = (group) => Array.from(page.matchAll(/<button[^>]*data-(category|window)="([^"]+)" aria-pressed="([^"]+)"[^>]*>/g),
    ([, key, value, pressed]) => ({
      dataset: { [key]: value }, pressed, disabled: true,
      addEventListener(type, fn) { assert.equal(type, "click"); this.click = fn; },
      setAttribute(name, value) { assert.equal(name, "aria-pressed"); this.pressed = value; },
    })).filter((button) => group in button.dataset);
  const buttons = readButtons("category");
  const windows = readButtons("window");
  assert.deepEqual(buttons.map((button) => [button.dataset.category, button.pressed]),
    [["all", "true"], ["giftcards", "false"], ["tech", "false"], ["games", "false"],
      ["beauty", "false"], ["wellness", "false"], ["kitchen", "false"], ["waterfilter", "false"],
      ["food", "false"], ["other", "false"]]);
  assert.deepEqual(windows.map((button) => [button.dataset.window, button.pressed]),
    [["recent", "true"], ["ongoing", "false"]]);

  let cards;
  const status = {};
  const selectors = {
    "#deals": { replaceChildren(...children) { cards = children; } },
    "#status": status,
    "#edition": {},
    "#page-title": {},
    "#hero-description": {},
    "#updated": { replaceChildren() {} },
    "#deal-template": { content: { cloneNode() {
      const elements = new Map();
      return { querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, { hidden: true, setAttribute() {} });
        return elements.get(selector);
      } };
    } } },
  };
  const now = Date.parse("2026-11-25T20:00:00Z");
  const deal = (title, category, hours = 1, active = true) => ({
    title, category, active, votes: 0, views: 0, comments: 0, score: 0,
    posted_at: new Date(now - hours * 3600000).toISOString(),
  });
  const tech = Array.from({ length: 6 }, (_, n) => deal(`tech ${n + 1}`, "tech"));
  runInNewContext(readFileSync("app.js", "utf8"), {
    document: { querySelector: (selector) => selectors[selector],
      querySelectorAll: (selector) => ({ ".category-filters button": buttons, ".window-filters button": windows })[selector],
      createElement: () => ({}) },
    Date: class extends Date { static now() { return now; } },
    fetch: async () => ({ ok: true, async json() {
      return { generated_at: new Date(now).toISOString(), ongoing_hours: 48, deals: [
        deal("expired", "tech", 25, false), deal("Shake Shack BOGO", "food", 32),
        deal("too old", "food", 49), deal("ended food offer", "food", 27, false),
        deal("gift", "giftcards"), ...tech,
        deal("Switch 2", "games"), deal("shampoo", "beauty"), deal("yoga mat", "wellness"),
        deal("coffee maker", "kitchen"), deal("expired cookware", "kitchen", 25, false),
        deal("RO system", "waterfilter"), deal("RO membrane", "waterfilter", 30),
        deal("ended RO filter", "waterfilter", 28, false),
        deal("future", "other", -1),
      ] };
    } }),
    navigator: {},
    sessionStorage,
  });
  await new Promise(setImmediate);

  const titles = () => cards.map((card) => card.querySelector(".deal-title").textContent);
  return { buttons, windows, status, titles, edition: selectors["#edition"], firstCard: () => cards[0] };
}

test("category filters show up to five recent deals in rank order and report shortages", async () => {
  const { buttons, status, titles, firstCard } = await loadSite();
  assert.ok(buttons.every((button) => !button.disabled));
  assert.deepEqual(titles(), ["gift", "tech 1", "tech 2", "tech 3", "tech 4"]);
  const [, giftcards, techFilter, games, beauty, wellness, kitchen, , , other] = buttons;
  techFilter.click();
  assert.deepEqual(titles(), ["tech 1", "tech 2", "tech 3", "tech 4", "tech 5"]);
  assert.deepEqual(buttons.map((button) => button.pressed),
    ["false", "false", "true", "false", "false", "false", "false", "false", "false", "false"]);
  assert.equal(firstCard().querySelector(".place").textContent, "#1");
  assert.equal(firstCard().querySelector(".deal-category").textContent, "Tech");
  assert.equal(firstCard().querySelector(".deal-category").hidden, false);
  assert.equal(status.hidden, true);
  giftcards.click();
  assert.deepEqual(titles(), ["gift"]);
  assert.match(status.textContent, /Only 1 deal in this category/);
  games.click();
  assert.deepEqual(titles(), ["Switch 2"]);
  assert.equal(firstCard().querySelector(".deal-category").textContent, "Switch 2 & PC games");
  assert.equal(status.textContent, "Only 1 deal in this category from the last 24 hours.");
  assert.equal(status.hidden, false);
  for (const [button, title, label] of [
    [beauty, "shampoo", "Beauty"], [wellness, "yoga mat", "Wellness & lifestyle"],
    [kitchen, "coffee maker", "Kitchen"],
  ]) {
    button.click();
    assert.deepEqual(titles(), [title]);
    assert.equal(firstCard().querySelector(".deal-category").textContent, label);
  }
  other.click();
  assert.deepEqual(titles(), []);
  assert.match(status.textContent, /No deals in this category/);
  buttons[0].click();
  assert.deepEqual(titles(), ["gift", "tech 1", "tech 2", "tech 3", "tech 4"]);
});

test("a reload restores the stored category and a fresh session defaults to All", async () => {
  const entries = new Map();
  const storage = { setItem: (key, value) => entries.set(key, value),
    getItem: (key) => entries.get(key) ?? null };
  const first = await loadSite(storage);
  first.buttons.find((button) => button.dataset.category === "wellness").click();
  const reloaded = await loadSite(storage);
  assert.deepEqual(reloaded.buttons.filter((button) => button.pressed === "true")
    .map((button) => button.dataset.category), ["wellness"]);
  assert.deepEqual(reloaded.titles(), ["yoga mat"]);
  const newSession = await loadSite();
  assert.equal(newSession.buttons[0].pressed, "true");
  assert.deepEqual(newSession.titles(), ["gift", "tech 1", "tech 2", "tech 3", "tech 4"]);
});

test("Ongoing keeps the selected category and ranks only active deals within its longer window", async () => {
  const entries = new Map();
  const storage = { setItem: (key, value) => entries.set(key, value),
    getItem: (key) => entries.get(key) ?? null };
  const first = await loadSite(storage);
  assert.ok(first.windows.every((button) => !button.disabled));
  assert.equal(first.edition.textContent, "Last 24h");
  first.windows[1].click();
  assert.deepEqual(first.titles(), ["Shake Shack BOGO", "gift", "tech 1", "tech 2", "tech 3"]);
  first.buttons.find((button) => button.dataset.category === "food").click();
  assert.equal(first.edition.textContent, "Ongoing");
  assert.equal(first.status.textContent, "Only 1 ongoing deal in this category.");
  assert.equal(first.firstCard().querySelector(".deal-category").textContent, "Food");
  const reloaded = await loadSite(storage);
  assert.deepEqual(reloaded.windows.map((button) => button.pressed), ["false", "true"]);
  assert.deepEqual(reloaded.titles(), ["Shake Shack BOGO"]);
  reloaded.windows[0].click();
  assert.deepEqual(reloaded.titles(), []);
  assert.match(reloaded.status.textContent, /No deals in this category from the last 24 hours/);
  reloaded.windows[1].click();
  assert.deepEqual(reloaded.titles(), ["Shake Shack BOGO"]);
  assert.deepEqual((await loadSite()).windows.map((button) => button.pressed), ["true", "false"]);
});

test("Reverse osmosis filters show their own ranking and label in both time windows", async () => {
  const { buttons, windows, status, titles, firstCard } = await loadSite();
  buttons.find((button) => button.dataset.category === "waterfilter").click();
  assert.deepEqual(titles(), ["RO system"]);
  assert.equal(firstCard().querySelector(".deal-category").textContent, "Reverse osmosis filters");
  assert.equal(status.textContent, "Only 1 deal in this category from the last 24 hours.");
  windows[1].click();
  assert.deepEqual(titles(), ["RO system", "RO membrane"]);
  assert.equal(status.textContent, "Only 2 ongoing deals in this category.");
});

test("the offline worker refreshes the scoped digest from the network before falling back", async () => {
  const scope = "https://example.test/deal-digest/";
  const data = `${scope}data/deals.json`;
  const entries = new Map();
  const cache = { put: (key, value) => Promise.resolve(entries.set(key, value)),
    match: (key) => entries.get(key) };
  let fetchEvent;
  let online = true;
  runInNewContext(readFileSync("sw.js", "utf8"), {
    self: { registration: { scope }, addEventListener: (type, fn) => {
      if (type === "fetch") fetchEvent = fn;
    } },
    caches: { open: () => cache }, URL, Response,
    fetch: () => {
      if (!online) throw new Error("Offline");
      return new Response("fresh");
    },
  });

  function request(url) {
    return new Promise((respondWith) => fetchEvent({ request: { url, method: "GET" }, respondWith }));
  }
  entries.set(data, new Response("old"));
  assert.equal(await (await request(data)).text(), "fresh");
  online = false;
  assert.equal(await (await request(data)).text(), "fresh");
  entries.set(scope, new Response("app shell"));
  assert.equal(await (await request(`${scope}index.html`)).text(), "app shell");
});
