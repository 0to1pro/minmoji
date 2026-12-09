// Peek page: the "Report" flow.

const form = document.querySelector(".report");
const toggle = document.querySelector(".btn-report");
const status = document.querySelector(".report-status");
const send = document.querySelector(".btn-send");

toggle.addEventListener("click", () => {
  form.hidden = !form.hidden;
  toggle.setAttribute("aria-expanded", String(!form.hidden));
  if (!form.hidden) form.querySelector("input")?.focus();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = new FormData(form);
  send.disabled = true;
  status.textContent = "Sending…";
  try {
    const res = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: form.dataset.code, reason: data.get("reason"), details: data.get("details") }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "Couldn't send that. Try again?");
    form.replaceChildren(Object.assign(document.createElement("p"), {
      className: "report-thanks",
      textContent: "Thanks! We'll take a look. 🙏",
    }));
    toggle.hidden = true;
  } catch (err) {
    status.textContent = err.message;
    send.disabled = false;
  }
});
