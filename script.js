const $ = (selector) => document.querySelector(selector);
const search = $("#chat-search");
const chats = [...document.querySelectorAll(".chat")];
const thread = $("#demo-thread");
const messages = $("#messages");
const input = $("#message");
const context = $("#chat-context");
const status = $("#save-status");
const dialog = $("#preview");
const modeButton = $("#mode");

const STORAGE_KEY = "relay-conversations-v1";
let currentConversation = [];
let currentTitle = "New conversation";
let isSending = false;
let researchMode = modeButton.getAttribute("aria-pressed") === "true";

const panels = {
  openers: [
    "Draft outreach openers",
    "Use Research mode to find and verify real company signals first, then ask Relay to draft personalized openers."
  ],
  maya: [
    "Reconnect with Maya",
    "This is sample content from the original demo. Start a research conversation to create a real, evidence-based follow-up."
  ],
  alex: [
    "Check in with Alex",
    "This is sample content from the original demo. Start a research conversation to create a real, evidence-based follow-up."
  ],
  followups: [
    "Upcoming follow-ups",
    "Follow-up tracking will appear here once you connect a real lead database."
  ]
};

function preview(title, body) {
  $("#preview-title").textContent = title;
  $("#preview-body").textContent = body;
  dialog.showModal();
}

function loadSavedConversation() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveConversation() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentConversation.slice(-40)));
    status.textContent = "Saved in this browser";
  } catch {
    status.textContent = "Could not save locally";
  }
}

function appendInlineText(parent, text) {
  // Render lightweight Markdown emphasis without inserting untrusted HTML.
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|\`[^\`]+\`)/g;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    const node = document.createElement(token.startsWith("\`") ? "code" : token.startsWith("**") ? "strong" : "em");
    node.textContent = token.startsWith("**") ? token.slice(2, -2) : token.slice(1, -1);
    parent.append(node);
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) parent.append(document.createTextNode(text.slice(lastIndex)));
}

function renderFormattedResponse(container, text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const p = document.createElement("p");
    p.className = "response-paragraph";
    paragraph.forEach((line, index) => {
      if (index) p.append(document.createElement("br"));
      appendInlineText(p, line);
    });
    container.append(p);
    paragraph = [];
  };

  const closeList = () => {
    if (list) {
      container.append(list);
      list = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const h = document.createElement(heading[1].length === 1 ? "h3" : "h4");
      h.className = "response-heading";
      appendInlineText(h, heading[2]);
      container.append(h);
      continue;
    }

    const bullet = line.match(/^[-*•]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const isOrdered = Boolean(numbered);
      if (!list || list.tagName.toLowerCase() !== (isOrdered ? "ol" : "ul")) {
        closeList();
        list = document.createElement(isOrdered ? "ol" : "ul");
        list.className = "response-list";
      }
      const item = document.createElement("li");
      appendInlineText(item, (bullet || numbered)[1]);
      list.append(item);
      continue;
    }

    closeList();
    paragraph.push(line);
  }

  flushParagraph();
  closeList();
}

function appendMessage(role, text, sources = []) {
  const wrapper = document.createElement("div");
  wrapper.className = role === "user" ? "message user-message" : "message assistant-message";

  const label = document.createElement("p");
  label.className = "message-label";
  label.textContent = role === "user" ? "You" : "Relay";
  wrapper.append(label);

  const body = document.createElement(role === "user" ? "p" : "div");
  body.className = role === "user" ? "bubble" : "local-reply";
  if (role === "user") body.textContent = text;
  else renderFormattedResponse(body, text);
  wrapper.append(body);

  if (role === "assistant" && sources.length) {
    const sourceBlock = document.createElement("div");
    sourceBlock.className = "relay-sources";
    const heading = document.createElement("p");
    heading.textContent = "Sources";
    sourceBlock.append(heading);

    for (const source of sources) {
      if (!source || typeof source.uri !== "string" || !/^https?:\/\//i.test(source.uri)) continue;
      const link = document.createElement("a");
      link.href = source.uri;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = source.title || source.uri;
      sourceBlock.append(link);
    }
    if (sourceBlock.querySelector("a")) wrapper.append(sourceBlock);
  }

  messages.append(wrapper);
  messages.scrollIntoView({ block: "end", behavior: "smooth" });
  return wrapper;
}

function renderConversation() {
  messages.replaceChildren();
  for (const item of currentConversation) {
    appendMessage(item.role, item.text, item.sources || []);
  }
}

function setBusy(busy) {
  isSending = busy;
  const send = $("#composer button[type='submit']");
  send.disabled = busy;
  send.textContent = busy ? "…" : "↑";
  send.setAttribute("aria-label", busy ? "Relay is responding" : "Send message");
  input.disabled = busy;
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
    for (const item of chats) {
      item.classList.toggle("selected", item === chat);
      if (item === chat) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    }
    currentConversation = [];
    messages.replaceChildren();
    thread.hidden = index !== 0;
    context.textContent = index === 0
      ? "SaaS founders in New York / sample conversation"
      : chat.firstChild.textContent.trim() + " / sample preview";
    status.textContent = "Sample conversation";
  });
});

$("#new-chat").addEventListener("click", () => {
  currentConversation = [];
  currentTitle = "New conversation";
  renderConversation();
  chats.forEach((chat) => {
    chat.classList.remove("selected");
    chat.removeAttribute("aria-current");
  });
  thread.hidden = true;
  context.textContent = currentTitle;
  status.textContent = "New conversation";
  input.focus();
});

$("#composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message || isSending) return;

  thread.hidden = true;
  const userMessage = { role: "user", text: message };
  currentConversation.push(userMessage);
  appendMessage("user", message);
  input.value = "";
  setBusy(true);
  status.textContent = "Relay is working…";

  const pending = appendMessage("assistant", researchMode
    ? "Researching your request and checking available sources…"
    : "Putting together a response…");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        mode: researchMode ? "research" : "draft",
        history: currentConversation.slice(0, -1).slice(-12)
      })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.error || `Relay request failed (${response.status}).`);
    }
    if (!result.text || typeof result.text !== "string") {
      throw new Error("Relay returned an empty response. Please try again.");
    }

    pending.remove();
    currentConversation.push({
      role: "assistant",
      text: result.text,
      sources: Array.isArray(result.sources) ? result.sources : []
    });
    appendMessage("assistant", result.text, result.sources || []);
    saveConversation();
  } catch (error) {
    pending.remove();
    const messageText = error instanceof Error ? error.message : "Something went wrong.";
    appendMessage("assistant", "Relay request failed: " + messageText);
    status.textContent = "Request failed";
  } finally {
    setBusy(false);
    input.focus();
  }
});

modeButton.addEventListener("click", () => {
  researchMode = !researchMode;
  modeButton.setAttribute("aria-pressed", String(researchMode));
  $("#mode-label").textContent = researchMode ? "Research mode" : "Draft mode";
  status.textContent = researchMode ? "Web research enabled" : "Draft mode enabled";
});

$("#refine").addEventListener("click", () => {
  input.value = "Refine the results to focus on ";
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
    ...currentConversation.map((item) => `${item.role === "user" ? "You" : "Relay"}: ${item.text}`)
  ].filter(Boolean).join("\n\n");

  try {
    await navigator.clipboard.writeText(summary);
    status.textContent = "Chat copied";
  } catch {
    preview("Copy chat", summary);
  }
});
