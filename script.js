const $ = (selector) => document.querySelector(selector);
const search = $("#chat-search");
const chats = [...document.querySelectorAll(".chat")];
const thread = $("#demo-thread");
const messages = $("#messages");
const input = $("#message");
const context = $("#chat-context");
const status = $("#save-status");
const dialog = $("#preview");

const panels = {
  openers: [
    "Three draft openers",
    "Maya: Congrats on Northstar’s Series A! I’d love to hear what the new funding makes possible for your team.\n\n" +
    "Alex: I saw Layerwork is expanding its sales team. How are you thinking about onboarding as the team grows?\n\n" +
    "Sam: Congrats on Metricly’s new product launch. What’s been the most interesting early customer feedback?"
  ],
  maya: [
    "Reconnect with Maya",
    "Hi Maya, congrats on Northstar’s Series A! I’d love to hear what’s next for the team. Would you be open to a quick catch-up next week?"
  ],
  alex: [
    "Check in with Alex",
    "Hi Alex, it was great connecting on Monday. I wanted to follow up on our introduction and see if there’s a good time to continue the conversation."
  ],
  followups: [
    "Upcoming follow-ups",
    "Today · 2:00 PM — Reconnect with Maya\nTomorrow · 9:00 AM — Check in with Alex"
  ]
};

function preview(title, body) {
  $("#preview-title").textContent = title;
  $("#preview-body").textContent = body;
  dialog.showModal();
}

function selectChat(active) {
  for (const chat of chats) {
    chat.classList.toggle("selected", chat === active);
    if (chat === active) chat.setAttribute("aria-current", "true");
    else chat.removeAttribute("aria-current");
  }
  messages.replaceChildren();
  input.value = "";
  status.textContent = active === chats[0] ? "Auto-saved" : "Local demo";
}

search.addEventListener("input", () => {
  const query = search.value.trim().toLowerCase();
  for (const chat of chats) {
    chat.hidden = !chat.textContent.toLowerCase().includes(query);
  }
  $("#no-chats").hidden = chats.some((chat) => !chat.hidden);
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !dialog.open) {
    event.preventDefault();
    search.focus();
  }
});

chats.forEach((chat, index) => {
  chat.addEventListener("click", () => {
    selectChat(chat);
    thread.hidden = index !== 0;
    context.textContent = index === 0
      ? "SaaS founders in New York / Dec 17"
      : chat.firstChild.textContent.trim() + " / Preview only";
  });
});

$("#new-chat").addEventListener("click", () => {
  selectChat(null);
  thread.hidden = true;
  context.textContent = "New conversation";
  input.focus();
});

$("#composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message) return;

  const bubble = document.createElement("p");
  bubble.className = "bubble";
  bubble.textContent = message;

  const reply = document.createElement("p");
  reply.className = "local-reply";
  reply.textContent = "Relay demo · Message added locally. No research was run.";
  messages.append(bubble, reply);
  input.value = "";
  input.focus();
  status.textContent = "Local demo";
});

$("#mode").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const research = button.getAttribute("aria-pressed") !== "true";
  button.setAttribute("aria-pressed", String(research));
  $("#mode-label").textContent = research ? "Research mode" : "Draft mode";
});

$("#refine").addEventListener("click", () => {
  input.value = "Refine this list to focus on ";
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
});

$("#view-evidence").addEventListener("click", () => {
  $("#evidence").focus();
  $("#evidence").scrollIntoView({ block: "nearest" });
});

document.querySelectorAll("[data-panel]").forEach((button) => {
  button.addEventListener("click", () => preview(...panels[button.dataset.panel]));
});

$("#share").addEventListener("click", async () => {
  const summary = [
    context.textContent,
    ...(!thread.hidden ? [thread.innerText] : []),
    messages.innerText
  ].filter(Boolean).join("\n\n");

  try {
    await navigator.clipboard.writeText(summary);
    status.textContent = "Chat copied";
  } catch {
    preview("Copy chat", summary);
  }
});
