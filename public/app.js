// minmoji frontend: no framework, no build step.

const FUN = Array.from(
  "🦊🍕🚀🐙🌈🦄🍩🎸🐸🌵🔥🍉🤖👾🦖🐝🍓🎈🧁🐳🦜🌻🍔🎲💎🪐🛸🥑🐼🎩🍭🦩🌮🎧👻🐢🍿🧩🏆⚡",
);
const pick = () => FUN[(Math.random() * FUN.length) | 0];
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (sel) => document.querySelector(sel);

const form = $(".shrink");
const input = $("#url");
const go = $(".btn-go");
const card = $(".card");
const oops = $(".oops");
const result = $(".result");
const slots = $(".result .slots");
const short = $(".short");
const actions = $(".result .actions");
const copyBtn = $(".btn-copy");
const openLink = $(".btn-open");
const tip = $(".tip");
const yay = $(".yay");

let shortUrl = "";

// ---------- ambience ----------

function fillSky() {
  const sky = $(".sky");
  if (!sky || calm) return;
  const count = innerWidth < 640 ? 14 : 26;
  for (let i = 0; i < count; i++) {
    const s = document.createElement("span");
    const dur = 16 + Math.random() * 18;
    s.textContent = pick();
    s.style.left = `${Math.random() * 100}%`;
    s.style.fontSize = `${20 + Math.random() * 38}px`;
    s.style.setProperty("--dur", `${dur}s`);
    s.style.setProperty("--delay", `${-Math.random() * dur}s`);
    s.style.setProperty("--sway", `${(Math.random() - 0.5) * 120}px`);
    s.style.setProperty("--spin", `${(Math.random() - 0.5) * 720}deg`);
    sky.append(s);
  }
}

function cycleWordmark() {
  const o = $(".wordmark-o");
  if (!o || calm) return;
  setInterval(() => {
    o.textContent = pick();
    o.animate(
      [{ transform: "scale(0.2) rotate(-90deg)" }, { transform: "scale(1.25) rotate(10deg)" }, { transform: "none" }],
      { duration: 420, easing: "ease-out" },
    );
  }, 1600);
}

function burst(x, y, count = 18, emojis = FUN, power = 1) {
  if (calm) return;
  for (let i = 0; i < count; i++) {
    const s = document.createElement("span");
    s.className = "confetti";
    s.textContent = emojis[(Math.random() * emojis.length) | 0];
    s.style.fontSize = `${18 + Math.random() * 26}px`;
    document.body.append(s);

    const angle = Math.random() * Math.PI * 2;
    const speed = (70 + Math.random() * 170) * power;
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed - 90 * power;
    const spin = (Math.random() - 0.5) * 900;
    const at = (tx, ty, r, sc) => `translate(${x + tx}px, ${y + ty}px) translate(-50%, -50%) rotate(${r}deg) scale(${sc})`;

    s.animate(
      [
        { transform: at(0, 0, 0, 0.3), opacity: 1 },
        { transform: at(dx, dy, spin * 0.5, 1.1), opacity: 1, offset: 0.35 },
        { transform: at(dx * 1.3, dy + 260 * power, spin, 0.8), opacity: 0 },
      ],
      { duration: 900 + Math.random() * 600, easing: "cubic-bezier(.2,.7,.4,1)" },
    ).finished.then(() => s.remove());
  }
}

document.addEventListener("pointerdown", (e) => {
  if (e.target.closest("a, button, input, label, .card, .sticker")) return;
  burst(e.clientX, e.clientY, 12);
});

// ---------- the slot machine ----------

function reelOf(emojis) {
  const reel = document.createElement("div");
  reel.className = "reel";
  for (const e of emojis) {
    const span = document.createElement("span");
    span.textContent = e;
    reel.append(span);
  }
  return reel;
}

function setSlotCount(n) {
  while (slots.children.length < n) {
    const slot = document.createElement("div");
    slot.className = "slot";
    slots.append(slot);
  }
  while (slots.children.length > n) slots.lastElementChild.remove();
}

function startSpinning(n) {
  setSlotCount(n);
  for (const slot of slots.children) spin(slot);
}

function spin(slot) {
  // Six random emojis, then the first one again, so the CSS loop is seamless.
  const strip = Array.from({ length: 6 }, pick);
  const reel = reelOf([...strip, strip[0]]);
  reel.classList.add("spinning");
  reel.style.animationDelay = `${-Math.random()}s`;
  slot.replaceChildren(reel);
}

async function land(slot, emoji, index) {
  const blur = Array.from({ length: 8 + index * 3 }, pick);
  const reel = reelOf([...blur, emoji]);
  slot.replaceChildren(reel);
  const h = reel.firstElementChild.getBoundingClientRect().height;
  if (calm) {
    reel.style.transform = `translateY(-${blur.length * h}px)`;
    return;
  }
  await reel.animate(
    [{ transform: "translateY(0)" }, { transform: `translateY(-${blur.length * h}px)` }],
    { duration: 520 + index * 230, easing: "cubic-bezier(.25,.9,.35,1.12)", fill: "forwards" },
  ).finished;
  slot.classList.remove("landed");
  void slot.offsetWidth; // restart the thunk animation
  slot.classList.add("landed");
}

// ---------- shorten ----------

/** Land the reels on `code`, then show the short link and its buttons. */
async function reveal(code, extra = []) {
  const emojis = Array.from(code);
  if (emojis.length !== slots.children.length) startSpinning(emojis.length);
  await Promise.all(emojis.map((emoji, i) => land(slots.children[i], emoji, i)));

  shortUrl = `${location.origin}/${code}`;
  const h = document.createElement("span");
  h.className = "host";
  h.textContent = `${location.host}/`;
  const c = document.createElement("span");
  c.className = "code";
  c.textContent = code;
  short.replaceChildren(h, c);
  openLink.href = shortUrl;
  actions.hidden = false;
  $(".tip-peek").textContent = `${location.host}/${code}+`;
  tip.hidden = false;
  actions.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });

  const box = slots.getBoundingClientRect();
  burst(box.left + box.width / 2, box.top + box.height / 2, 36, [...emojis, "✨", "🎉", ...extra], 1.5);
  copyBtn.focus({ preventScroll: true });
}

/** Put the result card in "reels spinning, waiting for the answer" mode. */
function spinUp(n = 3) {
  result.hidden = false;
  short.textContent = "";
  actions.hidden = true;
  tip.hidden = true;
  startSpinning(n);
  result.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
}

function showError(message) {
  result.hidden = true;
  yay.hidden = true;
  oops.textContent = `${message} 🙈`;
  oops.hidden = false;
  card.classList.remove("shake");
  void card.offsetWidth;
  card.classList.add("shake");
  input.focus();
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = input.value.trim();
  if (!url) return showError("Paste a link first!");

  oops.hidden = true;
  go.disabled = true;

  try {
    // Before the reels start, in case Turnstile wants a click.
    const turnstile = await turnstileToken();

    closeRig();
    yay.hidden = true;
    spinUp(3);

    const started = performance.now();
    const res = await fetch("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, turnstile }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showError(data.error || "Something went wonky. Try again?");
    // Let the reels spin a beat even when the API is instant: suspense is half the fun.
    if (!calm) await sleep(650 - (performance.now() - started));

    await reveal(data.code);
  } catch (err) {
    showError(err instanceof TypeError ? "Couldn't reach the emoji mines. Check your connection?" : err.message);
  } finally {
    go.disabled = false;
  }
});

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shortUrl);
  } catch {
    // Clipboard API blocked (e.g. insecure context): fall back to a selection.
    const ta = Object.assign(document.createElement("textarea"), { value: shortUrl });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  copyBtn.classList.add("copied");
  copyBtn.firstChild.textContent = "Copied! ";
  copyBtn.lastElementChild.textContent = "🎉";
  const r = copyBtn.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, 10, ["🎉", "✨", "💖"]);
  setTimeout(() => {
    copyBtn.classList.remove("copied");
    copyBtn.firstChild.textContent = "Copy ";
    copyBtn.lastElementChild.textContent = "📋";
  }, 1600);
});

$(".btn-again").addEventListener("click", () => {
  result.hidden = true;
  yay.hidden = true;
  input.value = "";
  input.focus();
});

input.addEventListener("input", () => (oops.hidden = true));

// ---------- Turnstile (only when the server put a site key on the page) ----------

const siteKey = document.querySelector('meta[name="turnstile-sitekey"]')?.content;
let widget = null; // Promise<widget id>
let pending = null;
let used = false;

function loadTurnstile() {
  if (!siteKey) return;
  widget = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onerror = () => reject(new Error("Couldn't load the robot check. Disable your blocker for this site?"));
    s.onload = () =>
      resolve(
        window.turnstile.render(".turnstile", {
          sitekey: siteKey,
          action: "create-link", // the worker rejects tokens minted for any other action
          appearance: "interaction-only", // invisible unless it really needs a click
          execution: "execute", // run when we ask, so tokens are fresh at submit time
          size: "flexible",
          callback: (token) => pending?.resolve(token),
          "error-callback": () => {
            pending?.reject(new Error("The robot check failed. Try again?"));
            return true;
          },
        }),
      );
    document.head.append(s);
  });
  widget.catch(() => {}); // surfaced on submit instead
}

async function turnstileToken() {
  if (!widget) return undefined;
  const id = await widget;
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    if (used) window.turnstile.reset(id); // tokens are single-use
    used = true;
    window.turnstile.execute(id);
  });
}

// ---------- the shop: rig the reels (only when the server says it's open) ----------

const shopOpen = document.querySelector('meta[name="minmoji-shop"]')?.content === "open";
const HOLD_KEY = "minmoji-hold";
const rig = $(".rig");
const rigBtn = $(".btn-rig");
const rigSlots = $(".rig-slots");
const rigStatus = $(".rig-status");
const rigGrid = $(".rig-grid");
const buyBtn = $(".btn-buy");

let shop = null; // Promise<config>
let kind = "rigged";
let chosen = []; // emoji or null, one per slot
let checking = 0; // drops stale availability answers

const loadShop = () =>
  (shop ??= fetch("/api/vanity").then((r) => (r.ok ? r.json() : Promise.reject(new Error("The shop is closed right now.")))));

function money(cents, currency) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

async function openRig(preset) {
  let cfg;
  try {
    cfg = await loadShop();
  } catch (err) {
    shop = null;
    return showError(err.message);
  }
  if (!rigGrid.childElementCount) buildPicker(cfg);
  if (preset) {
    kind = preset.kind;
    rig.querySelector(`input[value="${kind}"]`).checked = true;
    chosen = Array.from(preset.code);
  }
  rig.hidden = false;
  rigBtn.setAttribute("aria-expanded", "true");
  oops.hidden = true;
  result.hidden = true;
  renderSlots(); // checks availability if every slot is filled
  rig.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
}

function closeRig() {
  rig.hidden = true;
  rigBtn.setAttribute("aria-expanded", "false");
}

function buildPicker(cfg) {
  for (const el of rig.querySelectorAll("[data-price]")) {
    el.textContent = money(cfg.tiers[el.dataset.price].price, cfg.currency);
  }
  const jump = $(".rig-groups");
  for (const group of cfg.groups) {
    const head = document.createElement("h3");
    head.className = "rig-group";
    head.textContent = group.name;
    const tiles = document.createElement("div");
    tiles.className = "rig-tiles";
    for (const e of group.emojis) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tile";
      b.textContent = e;
      b.setAttribute("aria-label", `Add ${e}`);
      tiles.append(b);
    }
    // One section per group, so each sticky heading stops at its own group's end.
    const section = document.createElement("section");
    section.className = "rig-section";
    section.append(head, tiles);
    rigGrid.append(section);

    const j = document.createElement("button");
    j.type = "button";
    j.className = "chip jump";
    j.textContent = `${group.emojis[0]} ${group.name}`;
    j.addEventListener("click", () => {
      const top = section.getBoundingClientRect().top - rigGrid.getBoundingClientRect().top - rigGrid.clientTop;
      rigGrid.scrollBy({ top, behavior: calm ? "auto" : "smooth" });
    });
    jump.append(j);
  }
}

const tierLength = () => (kind === "rare" ? 2 : 3);

function renderSlots() {
  const n = tierLength();
  chosen = Array.from({ length: n }, (_, i) => chosen[i] ?? null);
  rigSlots.replaceChildren(
    ...chosen.map((e, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `slot rig-slot${e ? "" : " empty"}`;
      b.dataset.i = i;
      b.setAttribute("aria-label", e ? `${e}, tap to clear` : `Empty slot ${i + 1}`);
      const span = document.createElement("span");
      span.textContent = e ?? "?";
      b.append(span);
      return b;
    }),
  );
  updateStatus();
}

function updateStatus() {
  buyBtn.disabled = true;
  rigSlots.classList.remove("free", "taken");
  const left = chosen.filter((e) => !e).length;
  if (left) {
    rigStatus.textContent = left === chosen.length ? `Pick ${left} emojis 👇` : `${left} more to go 👇`;
    return;
  }
  checkCode();
}

async function checkCode() {
  const code = chosen.join("");
  const mine = ++checking;
  rigStatus.textContent = "Checking the vault… 🔍";
  try {
    const res = await fetch(`/api/vanity/check?kind=${kind}&code=${encodeURIComponent(code)}`);
    const data = await res.json().catch(() => ({}));
    if (mine !== checking) return;
    if (!res.ok) return void (rigStatus.textContent = `${data.error || "Couldn't check that one."} 🙈`);
    const cfg = await loadShop();
    const price = money(cfg.tiers[kind].price, cfg.currency);
    if (data.availability === "free") {
      rigSlots.classList.add("free");
      rigStatus.textContent = `✅ ${code} is free! Yours for ${price}${kind === "rare" ? " a year" : ""}.`;
      buyBtn.disabled = false;
    } else {
      rigSlots.classList.add("taken");
      rigStatus.textContent = data.availability === "held" ? `⏳ Someone's buying ${code} right now. Try another?` : `😬 ${code} is taken. Try another?`;
    }
  } catch {
    if (mine === checking) rigStatus.textContent = "Couldn't reach the vault. Check your connection? 🙈";
  }
}

function thunk(i) {
  const slot = rigSlots.children[i];
  slot.classList.remove("landed");
  void slot.offsetWidth;
  slot.classList.add("landed");
}

rigBtn?.addEventListener("click", () => (rig.hidden ? openRig() : closeRig()));
$(".rig-close")?.addEventListener("click", () => {
  closeRig();
  rigBtn.focus();
});

rig?.querySelector(".rig-tiers").addEventListener("change", (e) => {
  kind = e.target.value;
  renderSlots();
});

rigGrid?.addEventListener("click", (e) => {
  const tile = e.target.closest(".tile");
  if (!tile) return;
  let i = chosen.indexOf(null);
  if (i === -1) i = chosen.length - 1; // full: swap out the last one
  chosen[i] = tile.textContent;
  renderSlots();
  thunk(i);
  const r = tile.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, 6, [tile.textContent, "✨"], 0.6);
});

rigSlots?.addEventListener("click", (e) => {
  const slot = e.target.closest(".rig-slot");
  if (!slot || slot.classList.contains("empty")) return;
  chosen[Number(slot.dataset.i)] = null;
  renderSlots();
});

$(".btn-dice")?.addEventListener("click", async () => {
  const cfg = await loadShop();
  const all = cfg.groups.flatMap((g) => g.emojis);
  chosen = chosen.map(() => all[(Math.random() * all.length) | 0]);
  checking++; // ignore answers for the old pick while the reels turn
  rigStatus.textContent = "🎲🎲🎲";
  buyBtn.disabled = true;
  rigSlots.classList.remove("free", "taken");
  for (const slot of rigSlots.children) spin(slot);
  if (!calm) await sleep(350);
  await Promise.all(chosen.map((e, i) => land(rigSlots.children[i], e, i)));
  renderSlots();
});

buyBtn?.addEventListener("click", async () => {
  const url = input.value.trim();
  if (!url) {
    showError("Paste the link it should point to first!");
    rig.hidden = false;
    return;
  }
  const code = chosen.join("");
  buyBtn.disabled = true;
  rigStatus.textContent = "Opening the till… 💸";
  try {
    const turnstile = await turnstileToken();
    const res = await fetch("/api/vanity/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, code, url, turnstile }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409) {
      rigSlots.classList.add("taken");
      return void (rigStatus.textContent = `😬 ${data.error}`);
    }
    if (!res.ok) {
      rigStatus.textContent = "";
      showError(data.error || "Something went wonky. Try again?");
      rig.hidden = false;
      buyBtn.disabled = false;
      return;
    }
    // So backing out can let go of the code straight away, and put everything back as it was.
    sessionStorage.setItem(HOLD_KEY, JSON.stringify({ code, kind, url, session: data.session, token: data.release }));
    rigStatus.textContent = "Off to checkout… 🛒";
    location.assign(data.checkout);
  } catch (err) {
    buyBtn.disabled = false;
    rigStatus.textContent = `${err instanceof TypeError ? "Couldn't reach the till. Check your connection?" : err.message} 🙈`;
  }
});

/** Back from Stripe Checkout, paid: wait for the minmoji to go live, then roll it in. */
async function welcomeBack(sessionId) {
  sessionStorage.removeItem(HOLD_KEY);
  spinUp(3);
  for (let attempt = 0; attempt < 30; attempt++) {
    let data = {};
    try {
      const res = await fetch(`/api/vanity/session?id=${encodeURIComponent(sessionId)}`);
      data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || "We couldn't find that checkout.");
    } catch {
      // flaky network: keep spinning and ask again
    }
    if (data.status === "ready") {
      history.replaceState(null, "", "/");
      if (!calm) await sleep(400);
      await reveal(data.code, ["💸", "👑", "🎰"]);
      const cfg = await loadShop().catch(() => null);
      yay.replaceChildren(`It's yours! ${data.kind === "rare" ? "Rare" : "Rigged"} minmoji, live now 🎉`);
      if (data.kind === "rare" && cfg?.portal) {
        const a = Object.assign(document.createElement("a"), { href: cfg.portal, textContent: "Manage your rental", rel: "noopener" });
        yay.append(" · ", a);
      }
      yay.hidden = false;
      return;
    }
    if (data.status === "expired") {
      history.replaceState(null, "", "/");
      return showError("That checkout expired before it was paid. Nothing was charged.");
    }
    if (data.status === "refunded") {
      history.replaceState(null, "", "/");
      return showError("Someone grabbed that code a split second before you, so we refunded you. Sorry!");
    }
    await sleep(1500);
  }
  result.hidden = true;
  showError("Payment's in, but your minmoji is still warming up. Refresh this page in a minute.");
}

/** Back from Stripe Checkout without paying: free the code, and put their link and picks back. */
async function backedOut() {
  history.replaceState(null, "", "/");
  const hold = JSON.parse(sessionStorage.getItem(HOLD_KEY) ?? "null");
  sessionStorage.removeItem(HOLD_KEY);
  if (!hold) return;
  if (!input.value) input.value = hold.url ?? "";

  const ask = (path, init) => fetch(path, init).then((r) => r.json()).catch(() => ({}));
  const { released } = await ask("/api/vanity/release", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: hold.code, token: hold.token }),
  });
  // Nothing to release? They may have paid and then pressed Back, so don't say "no charge" on a guess.
  const status = released ? "expired" : (await ask(`/api/vanity/session?id=${encodeURIComponent(hold.session)}`)).status;
  if (status === "ready") {
    closeRig();
    return welcomeBack(hold.session);
  }
  if (status === "expired") {
    yay.textContent = `No charge. ${hold.code} is back in the vault if you change your mind.`;
    yay.hidden = false;
  }
  await openRig({ code: hold.code, kind: hold.kind });
}

if (shopOpen) {
  $(".rig-cta").hidden = false;
  const params = new URLSearchParams(location.search);
  if (params.has("bought")) welcomeBack(params.get("bought"));
  // A leftover hold means they left checkout with the browser's Back button, not Stripe's link.
  else if (params.has("cancelled") || sessionStorage.getItem(HOLD_KEY)) backedOut();
  // …and Back can also bring this page back from memory, without running it again.
  addEventListener("pageshow", (e) => e.persisted && sessionStorage.getItem(HOLD_KEY) && backedOut());
}

fillSky();
cycleWordmark();
loadTurnstile();
