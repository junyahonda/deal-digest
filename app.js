const list = document.querySelector("#deals");
const status = document.querySelector("#status");
const updated = document.querySelector("#updated");
const template = document.querySelector("#deal-template");
const edition = document.querySelector("#edition");
const heroTitle = document.querySelector("#page-title");
const heroDescription = document.querySelector("#hero-description");
const categoryButtons = document.querySelectorAll(".category-filters button");
const windowButtons = document.querySelectorAll(".window-filters button");
const categories = new Map([
  ["giftcards", "Gift cards"], ["tech", "Tech"], ["games", "Switch 2 & PC games"],
  ["beauty", "Beauty"], ["wellness", "Wellness & lifestyle"], ["kitchen", "Kitchen"],
  ["waterfilter", "Reverse osmosis filters"], ["food", "Food"], ["other", "Others"],
]);
const filterKey = "deal-digest-category";
const windowKey = "deal-digest-window";
const fullDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium", timeStyle: "short",
});
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "always", style: "short" });
const numbers = new Intl.NumberFormat();
const signed = new Intl.NumberFormat(undefined, { signDisplay: "exceptZero" });
const hour = 60 * 60 * 1000;

function renderDeal(deal, position, now) {
  const card = template.content.cloneNode(true);
  const set = (selector, value) => {
    card.querySelector(selector).textContent = value;
  };
  const posted = card.querySelector(".posted");
  const hours = Math.floor((now - new Date(deal.posted_at)) / hour);
  posted.dateTime = deal.posted_at;
  posted.title = fullDate.format(new Date(deal.posted_at));
  posted.textContent = hours < 1 ? "Under 1 hr ago" : relative.format(-hours, "hour");
  set(".place", `#${position}`);
  set(".store", deal.store || "Slickdeals");
  set(".deal-title", deal.title);
  if (deal.price) set(".price", deal.price);
  else card.querySelector(".price").hidden = true;
  const category = card.querySelector(".deal-category");
  if (category && categories.has(deal.category)) {
    category.textContent = categories.get(deal.category);
    category.hidden = false;
  }
  set(".votes", signed.format(deal.votes));
  set(".views", numbers.format(deal.views));
  set(".comments", numbers.format(deal.comments));
  set(".score", numbers.format(deal.score));
  const link = card.querySelector(".deal-link");
  link.href = deal.link;
  const title = card.querySelector(".deal-title");
  title.id = `deal-title-${position}`;
  link.id = `deal-link-${position}`;
  link.setAttribute("aria-labelledby", `${link.id} ${title.id}`);
  if (deal.image) {
    const image = card.querySelector("img");
    image.addEventListener("load", () => {
      image.hidden = false;
      image.previousElementSibling.setAttribute("hidden", "");
    }, { once: true });
    image.src = deal.image;
  }
  return card;
}

function renderRanking(digest, category, mode) {
  const ongoing = mode === "ongoing";
  for (const button of categoryButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.category === category));
  }
  for (const button of windowButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.window === mode));
  }
  edition.textContent = ongoing ? "Ongoing" : "Last 24h";
  heroTitle.textContent = ongoing ? "Top ongoing deals." : "Today’s top deals.";
  heroDescription.textContent = ongoing
    ? "Up to five deals Slickdeals marked as active at the last refresh, ranked by votes, views and comments."
    : "Five standout Slickdeals from the last 24 hours, ranked by votes, views and comments.";
  const now = Date.now();
  const windowHours = ongoing ? digest.ongoing_hours : 24;
  const ranked = digest.deals.filter((deal) => {
    const age = now - new Date(deal.posted_at);
    return age >= 0 && age <= windowHours * hour && (!ongoing || deal.active === true)
      && (category === "all" || deal.category === category);
  }).slice(0, 5);
  list.replaceChildren(...ranked.map((deal, i) => renderDeal(deal, i + 1, now)));
  const notices = [];
  if (!ranked.length) {
    if (ongoing) {
      notices.push(category === "all"
        ? "No ongoing deals in the latest snapshot. Check back after the next refresh."
        : "No ongoing deals in this category.");
    } else {
      notices.push(category === "all"
        ? "No deals from the last 24 hours in the latest snapshot. Check back after the next refresh."
        : "No deals in this category from the last 24 hours.");
    }
  } else if (category !== "all" && ranked.length < 5) {
    const deals = ranked.length === 1 ? "deal" : "deals";
    notices.push(ongoing
      ? `Only ${ranked.length} ongoing ${deals} in this category.`
      : `Only ${ranked.length} ${deals} in this category from the last 24 hours.`);
  }
  if (ranked.length && now - new Date(digest.generated_at) > 2 * hour) {
    notices.push("The hourly refresh is delayed. This is the last available ranking.");
  }
  status.textContent = notices.join(" ");
  status.hidden = !notices.length;
}

function savedSelection(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {}
}

function saveSelection(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch {}
}

async function loadDeals() {
  try {
    const response = await fetch("./data/deals.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const digest = await response.json();
    const generated = new Date(digest.generated_at);
    const time = document.createElement("time");
    time.dateTime = generated.toISOString();
    time.textContent = fullDate.format(generated);
    updated.replaceChildren("Updated ", time);
    let category = savedSelection(filterKey);
    if (!categories.has(category)) category = "all";
    let mode = savedSelection(windowKey) === "ongoing" ? "ongoing" : "recent";
    renderRanking(digest, category, mode);
    for (const button of categoryButtons) {
      button.disabled = false;
      button.addEventListener("click", () => {
        category = button.dataset.category;
        saveSelection(filterKey, category);
        renderRanking(digest, category, mode);
      });
    }
    for (const button of windowButtons) {
      button.disabled = false;
      button.addEventListener("click", () => {
        mode = button.dataset.window;
        saveSelection(windowKey, mode);
        renderRanking(digest, category, mode);
      });
    }
  } catch {
    status.textContent = "The deal ranking couldn’t load. Try refreshing this page.";
  }
}

loadDeals();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("Deal Digest offline mode is unavailable:", error);
  });
}
