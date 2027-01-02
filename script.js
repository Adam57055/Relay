const $ = (selector) => document.querySelector(selector);
// Remove a stray standalone "/n" text node if one was accidentally rendered at the page top.
{
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(node => {
    if (/^\s*\/n(?:\s|$)/.test(node.nodeValue)) {
      node.nodeValue = node.nodeValue.replace(/^(\s*)\/n/, "$1");
    }
  });
}
const search = $("#chat-search");
const savedChats = $("#saved-chats");
const thread = $("#demo-thread");
const messages = $("#messages");
const input = $("#message");
const context = $("#chat-context");
const status = $("#save-status");
const dialog = $("#preview");
const modeSelect = $("#mode-select");
const STORAGE_KEY = "relay-conversations-v2";
let conversations = readStore();
let activeId = null;
let currentConversation = [];
let currentTitle = "New conversation";
let isSending = false;
let currentMode = modeSelect.value || "executive";

async function getRelayAccessToken() {
  try { return await window.RelayData?.ensureSession() || null; }
  catch (error) {
    console.warn("[Relay storage] Could not establish a guest session:", error.message);
    return null;
  }
}

function readStore() {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations)); status.textContent = "Saved in this browser"; }
  catch { status.textContent = "Local save unavailable"; }
}
function titleFrom(text) { return text.trim().replace(/\s+/g, " ").slice(0, 42) || "New conversation"; }
function renderSavedChats() {
  savedChats.replaceChildren();
  const query = search.value.trim().toLowerCase();
  const visible = conversations.filter(item => (item.title + " " + item.messages.map(m=>m.text).join(" ")).toLowerCase().includes(query));
  visible.forEach(item => {
    const button = document.createElement("button");
    button.className = "chat" + (item.id === activeId ? " selected" : "");
    button.type = "button";
    button.setAttribute("aria-current", item.id === activeId ? "true" : "false");
    button.textContent = item.title;
    const small = document.createElement("small");
    small.textContent = item.messages.length + " messages";
    button.append(small);
    button.addEventListener("click", () => openConversation(item.id));
    savedChats.append(button);
  });
  $("#no-chats").hidden = visible.length > 0;
  $("#no-chats").textContent = conversations.length ? "No matching conversations." : "Your conversations will appear here.";
  $("#conversation-count").textContent = conversations.length;
  try {
    const leads = JSON.parse(localStorage.getItem("relay-workspace-leads-v1") || "[]");
    $("#lead-count").textContent = Array.isArray(leads) ? leads.length : 0;
    $("#followup-count").textContent = Array.isArray(leads) ? leads.filter(lead => lead.kind === "overdue").length : 0;
  } catch { $("#lead-count").textContent = "0"; $("#followup-count").textContent = "0"; }
}
function appendInlineText(parent, text) {
  const pattern = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|https?:\/\/[^\s<>]+)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith("[")) {
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) {
        const anchor = document.createElement("a");
        anchor.href = link[2];
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.textContent = link[1];
        parent.append(anchor);
      }
    } else if (/^https?:\/\//.test(token)) {
      const anchor = document.createElement("a");
      anchor.href = token.replace(/[.,;!?]+$/, "");
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = token;
      parent.append(anchor);
    } else {
      const node = document.createElement(token.startsWith("`") ? "code" : token.startsWith("**") ? "strong" : "em");
      node.textContent = token.startsWith("**") ? token.slice(2, -2) : token.slice(1, -1);
      parent.append(node);
    }
    last = match.index + token.length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}
function renderFormattedResponse(container,text) {
  text = String(text || "").replace(/^\/n(?:\r?\n)?/i, "");
  let paragraph=[], list=null;
  const flush=()=>{if(!paragraph.length)return;const p=document.createElement("p");p.className="response-paragraph";paragraph.forEach((line,i)=>{if(i)p.append(document.createElement("br"));appendInlineText(p,line)});container.append(p);paragraph=[]};
  const close=()=>{if(list){container.append(list);list=null}};
  for(const raw of String(text||"").replace(/\r\n?/g,"\n").split("\n")){
    const line=raw.trim();
    if(!line){flush();close();continue}
    // Treat Markdown divider lines as spacing, not visible separator rules.
    if(/^(?:-{3,}|_{3,}|\*\s*\*\s*\*)$/.test(line)){flush();close();continue}
    const heading=line.match(/^(#{1,3})\s+(.+)$/);
    const boldHeading=line.match(/^\*\*(.+?)\*\*:?$/);
    if(heading||boldHeading){
      flush();close();
      const h=document.createElement("h3");
      h.className="response-heading";
      appendInlineText(h,heading?heading[2]:boldHeading[1]);
      container.append(h);
      continue;
    }
    const checklist=line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if(checklist){
      flush();
      if(!list||list.className!=="response-checklist"){close();list=document.createElement("ul");list.className="response-checklist"}
      const li=document.createElement("li");
      const mark=document.createElement("span");
      mark.className="checklist-mark"+(checklist[1].toLowerCase()==="x"?" is-checked":"");
      mark.setAttribute("aria-hidden","true");
      mark.textContent=checklist[1].toLowerCase()==="x"?"✓":"";
      li.append(mark);
      const content=document.createElement("span");
      appendInlineText(content,checklist[2]);
      li.append(content);
      list.append(li);
      continue;
    }
    const bullet=line.match(/^[-*•]\s+(.+)$/), numbered=line.match(/^\d+[.)]\s+(.+)$/);
    if(bullet||numbered){flush();const ordered=!!numbered;if(!list||list.tagName.toLowerCase()!==(ordered?"ol":"ul")){close();list=document.createElement(ordered?"ol":"ul");list.className="response-list"}const li=document.createElement("li");appendInlineText(li,(bullet||numbered)[1]);list.append(li);continue}
    close();paragraph.push(line);
  } flush();close();
}
function appendMessage(role,text,sources=[]) {
  const wrap=document.createElement("article");wrap.className="message "+(role==="user"?"user-message":"assistant-message");
  const label=document.createElement("p");label.className="message-label";label.textContent=role==="user"?"You":"Relay";wrap.append(label);
  const body=document.createElement(role==="user"?"p":"div");body.className=role==="user"?"bubble":"local-reply";
  if(role==="user")body.textContent=text;else renderFormattedResponse(body,text);wrap.append(body);
  if(role==="assistant"&&sources.length){const block=document.createElement("div");block.className="relay-sources";const heading=document.createElement("p");heading.textContent="Sources";block.append(heading);
    sources.forEach(source=>{if(!source||typeof source.uri!=="string"||!/^https?:\/\//i.test(source.uri))return;const a=document.createElement("a");a.href=source.uri;a.target="_blank";a.rel="noopener noreferrer";a.textContent=source.title||source.uri;block.append(a)});
    if(block.querySelector("a"))wrap.append(block)}
  messages.append(wrap);wrap.scrollIntoView({block:"nearest",behavior:"smooth"});return wrap;
}
function renderConversation() {
  messages.replaceChildren();currentConversation.forEach(m=>appendMessage(m.role,m.text,m.sources||[]));
  thread.hidden=currentConversation.length>0;
}
function saveActive() {
  let item = conversations.find(c => c.id === activeId);
  if (!activeId || !/^[0-9a-f-]{36}$/i.test(activeId)) {
    activeId = crypto.randomUUID();
    if (item) item.id = activeId;
  }
  currentConversation.forEach(message => { if (!message.id) message.id = crypto.randomUUID(); });
  if (!item) { item = { id: activeId, title: currentTitle, messages: [] }; conversations.unshift(item); }
  item.title = currentTitle;
  item.messages = currentConversation;
  persist(); renderSavedChats();
  if (window.RelayData) {
    window.RelayData.saveConversation(item)
      .then(() => { status.textContent = "Saved to your Relay workspace"; })
      .catch(error => { console.warn("[Relay cloud save]", error.message); status.textContent = "Saved in this browser · cloud sync unavailable"; });
  }
}
function openConversation(id) {
  const item=conversations.find(c=>c.id===id);if(!item)return;
  activeId=id;currentTitle=item.title;currentConversation=item.messages||[];
  context.textContent=currentTitle;status.textContent="Saved in this browser";renderConversation();renderSavedChats();
}
function newConversation() {
  activeId=null;currentTitle="New conversation";currentConversation=[];renderConversation();
  context.textContent=currentTitle;status.textContent="New conversation";renderSavedChats();input.focus();
}
function setBusy(busy) {
  isSending=busy;const send=$("#composer button[type='submit']");send.disabled=busy;send.textContent=busy?"…":"↑";
  send.setAttribute("aria-label",busy?"Relay is responding":"Send message");input.disabled=busy;
}
search.addEventListener("input",renderSavedChats);
document.addEventListener("keydown",event=>{
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();search.focus()}
  if((event.metaKey||event.ctrlKey)&&event.key==="Enter"&&!isSending){$("#composer").requestSubmit()}
});
$("#new-chat").addEventListener("click",newConversation);
document.querySelectorAll("[data-prompt]").forEach(button=>button.addEventListener("click",()=>{input.value=button.dataset.prompt;input.focus()}));
$("#composer").addEventListener("submit",async event=>{
  event.preventDefault();const prompt=input.value.trim();if(!prompt||isSending)return;
  thread.hidden=true;
  currentConversation.push({id:crypto.randomUUID(),role:"user",text:prompt});appendMessage("user",prompt);input.value="";setBusy(true);status.textContent="Relay is working…";
  const pending=appendMessage("assistant",currentMode==="research"?"Researching your request and checking available sources…":currentMode==="executive"?"Reviewing the business situation and prioritizing the next move…":currentMode==="sales"?"Building a sales approach…":currentMode==="negotiation"?"Preparing a negotiation strategy…":"Preparing your response…");
  try{
    const accessToken = await getRelayAccessToken();
    const requestHeaders = {"Content-Type":"application/json"};
    if (accessToken) requestHeaders.Authorization = "Bearer " + accessToken;
    const response=await fetch("/api/chat",{method:"POST",headers:requestHeaders,body:JSON.stringify({message:prompt,mode:currentMode,history:currentConversation.slice(0,-1).slice(-12)})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||`Relay request failed (${response.status}).`);
    if(typeof result.text!=="string"||!result.text.trim())throw new Error("Relay returned an empty response.");
    pending.remove();currentConversation.push({id:crypto.randomUUID(),role:"assistant",text:result.text,sources:Array.isArray(result.sources)?result.sources:[]});
    appendMessage("assistant",result.text,result.sources||[]);
    const visitorId = window.RelayData?.user?.id || "local";
    const activationKey = "relay-activated-before:" + visitorId;
    if (!localStorage.getItem(activationKey)) {
      localStorage.setItem(activationKey, "1");
      window.RelayData?.track("agent_activated");
    }
    window.RelayData?.track("feature_used", { mode: currentMode });
    window.RelayData?.track("conversation_completed");
    if(currentTitle==="New conversation")currentTitle=titleFrom(prompt);saveActive();context.textContent=currentTitle;
  }catch(error){pending.remove();appendMessage("assistant","Relay request failed: "+(error.message||"Please try again."));status.textContent="Request failed"}
  finally{setBusy(false);input.focus()}
});
const modePicker = document.querySelector("#mode-picker");
const modeTrigger = document.querySelector("#mode-trigger");
const modeMenu = document.querySelector("#mode-menu");
const modeCurrent = document.querySelector("#mode-current");
const modeOptions = [...document.querySelectorAll(".mode-option")];
const modeNames = {
  research: '<strong>Research</strong>',
  draft: '<strong>Draft</strong>',
  sales: '<strong>Sales</strong>',
  negotiation: '<strong>Negotiation</strong>',
  executive: '<strong>Executive <em>CEO 2.0</em></strong>'
};
function closeModeMenu(returnFocus = false) {
  if (!modePicker || modeMenu.hidden) return;
  modePicker.classList.remove("is-open");
  modeTrigger.setAttribute("aria-expanded", "false");
  modeMenu.classList.remove("is-visible");
  window.setTimeout(() => { if (!modePicker.classList.contains("is-open")) modeMenu.hidden = true; }, 180);
  if (returnFocus) modeTrigger.focus();
}
function openModeMenu() {
  modeMenu.hidden = false;
  requestAnimationFrame(() => {
    modePicker.classList.add("is-open");
    modeMenu.classList.add("is-visible");
    modeTrigger.setAttribute("aria-expanded", "true");
  });
  modeOptions.find(option => option.dataset.mode === currentMode)?.focus({ preventScroll: true });
}
function chooseMode(value) {
  currentMode = value;
  modeSelect.value = value;
  modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
  modeCurrent.innerHTML = modeNames[value];
  modeOptions.forEach(option => {
    const selected = option.dataset.mode === value;
    option.setAttribute("aria-selected", String(selected));
    option.tabIndex = selected ? 0 : -1;
    option.querySelector(".mode-check")?.remove();
    if (selected) option.insertAdjacentHTML("beforeend", '<span class="mode-check" aria-hidden="true">✓</span>');
  });
  closeModeMenu();
}
modeSelect.addEventListener("change", () => {
  const labels = { research: "Research mode selected", draft: "Draft mode selected", sales: "Sales mode selected", negotiation: "Negotiation mode selected", executive: "Executive mode selected" };
  status.textContent = labels[currentMode] || "Mode updated";
});
modeTrigger.addEventListener("click", () => modeMenu.hidden ? openModeMenu() : closeModeMenu());
modeOptions.forEach(option => {
  option.tabIndex = option.dataset.mode === currentMode ? 0 : -1;
  option.addEventListener("click", () => chooseMode(option.dataset.mode));
  option.addEventListener("keydown", event => {
    const index = modeOptions.indexOf(option);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      modeOptions[(index + (event.key === "ArrowDown" ? 1 : -1) + modeOptions.length) % modeOptions.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      modeOptions[event.key === "Home" ? 0 : modeOptions.length - 1].focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseMode(option.dataset.mode);
      modeTrigger.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeModeMenu(true);
    }
  });
});
document.addEventListener("pointerdown", event => {
  if (!modePicker.contains(event.target)) closeModeMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeModeMenu(true);
});
const refineButton = $("#refine");
if (refineButton) {
  refineButton.addEventListener("click", () => {
    input.value = "Refine the previous results using these criteria: ";
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
}
const viewEvidenceButton = $("#view-evidence");
if (viewEvidenceButton) {
  viewEvidenceButton.addEventListener("click", () => {
    const evidencePanel = $("#evidence");
    if (!evidencePanel) return;
    evidencePanel.focus();
    evidencePanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}
$("#share").addEventListener("click",async()=>{const text=[currentTitle,...currentConversation.map(m=>(m.role==="user"?"You: ":"Relay: ")+m.text)].join("\n\n");try{await navigator.clipboard.writeText(text);status.textContent="Conversation copied"}catch{$("#preview-title").textContent="Copy conversation";$("#preview-body").textContent=text;dialog.showModal()}});
renderSavedChats();renderConversation();
if (window.RelayData) {
  window.RelayData.loadConversations().then(cloudChats => {
    if (!Array.isArray(cloudChats)) return;
    if (cloudChats.length) {
      conversations = cloudChats;
      persist();
      renderSavedChats();
      if (!activeId && currentConversation.length === 0) renderConversation();
    } else if (conversations.length) {
      conversations.forEach(chat => {
        if (!/^[0-9a-f-]{36}$/i.test(chat.id)) chat.id = crypto.randomUUID();
        (chat.messages || []).forEach(message => { if (!message.id) message.id = crypto.randomUUID(); });
        window.RelayData.saveConversation(chat).catch(error => console.warn("[Relay migration]", error.message));
      });
      persist();
    }
  }).catch(error => console.warn("[Relay cloud history]", error.message));
}
window.addEventListener("relay:delete-local-history", () => {
  conversations = []; activeId = null; currentConversation = [];
  persist(); renderSavedChats(); renderConversation();
});
const composePrompt = new URLSearchParams(location.search).get("compose");
if (composePrompt) { input.value = composePrompt; input.focus(); }
