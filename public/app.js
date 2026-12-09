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
const slots = $(".slots");
const short = $(".short");
const actions = $(".actions");
const copyBtn = $(".btn-copy");
const openLink = $(".btn-open");
const tip = $(".tip");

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

function showError(message) {
  result.hidden = true;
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

    result.hidden = false;
    short.textContent = "";
    actions.hidden = true;
    tip.hidden = true;
    startSpinning(3);
    result.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });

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

    const emojis = Array.from(data.code);
    if (emojis.length !== slots.children.length) startSpinning(emojis.length);
    await Promise.all(emojis.map((emoji, i) => land(slots.children[i], emoji, i)));

    shortUrl = `${location.origin}/${data.code}`;
    const host = location.host;
    short.innerHTML = "";
    const h = document.createElement("span");
    h.className = "host";
    h.textContent = `${host}/`;
    const c = document.createElement("span");
    c.className = "code";
    c.textContent = data.code;
    short.append(h, c);
    openLink.href = shortUrl;
    actions.hidden = false;
    $(".tip-peek").textContent = `${location.host}/${data.code}+`;
    tip.hidden = false;
    actions.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });

    const box = slots.getBoundingClientRect();
    burst(box.left + box.width / 2, box.top + box.height / 2, 36, [...emojis, "✨", "🎉"], 1.5);
    copyBtn.focus({ preventScroll: true });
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

fillSky();
cycleWordmark();
loadTurnstile();
