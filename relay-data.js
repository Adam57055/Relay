/* Relay guest identity, cloud conversation storage, and privacy-conscious event tracking.
   Requires the Supabase JS v2 CDN script to load before this file. */
(() => {
  const state = { client: null, ready: null, user: null };
  const CONFIG_URL = "/api/supabase-config";

  async function initialize() {
    if (!window.supabase?.createClient) throw new Error("Supabase client library did not load.");
    const response = await fetch(CONFIG_URL, { cache: "no-store" });
    const config = await response.json().catch(() => ({}));
    if (!response.ok || !config.url || !config.key) {
      throw new Error(config.error || "Relay storage is not configured.");
    }
    state.client = window.supabase.createClient(config.url, config.key);
    let { data, error } = await state.client.auth.getSession();
    if (error) throw error;
    if (!data.session) {
      ({ data, error } = await state.client.auth.signInAnonymously());
      if (error) throw error;
    }
    state.user = data.user || data.session?.user || null;
    state.client.auth.onAuthStateChange((_event, session) => {
      state.user = session?.user || null;
    });
    return state.client;
  }

  function ready() {
    if (!state.ready) state.ready = initialize().catch(error => {
      state.ready = null;
      console.warn("[Relay storage]", error.message);
      return null;
    });
    return state.ready;
  }

  async function ensureSession() {
    const client = await ready();
    if (!client) return null;
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data.session) {
      const result = await client.auth.signInAnonymously();
      if (result.error) throw result.error;
      state.user = result.data.user;
      return result.data.session?.access_token || null;
    }
    state.user = data.session.user;
    return data.session.access_token;
  }

  async function track(eventName, metadata = {}) {
    try {
      const client = await ready();
      if (!client || !state.user?.id) return;
      const allowed = ["page_view", "returning_session", "agent_activated", "conversation_completed", "feature_used"];
      if (!allowed.includes(eventName)) return;
      const safeMetadata = {};
      if (eventName === "feature_used" && ["research", "draft"].includes(metadata.mode)) {
        safeMetadata.mode = metadata.mode;
      }
      const { error } = await client.from("relay_events").insert({
        visitor_id: state.user.id,
        event_name: eventName,
        metadata: safeMetadata
      });
      if (error) console.warn("[Relay analytics]", error.message);
    } catch (error) {
      console.warn("[Relay analytics]", error.message);
    }
  }

  async function loadConversations() {
    const client = await ready();
    if (!client || !state.user?.id) return null;
    const { data: chats, error } = await client.from("relay_conversations")
      .select("id,title,created_at,updated_at")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    if (!chats?.length) return [];
    const ids = chats.map(chat => chat.id);
    const { data: rows, error: messageError } = await client.from("relay_messages")
      .select("id,conversation_id,role,content,sources,created_at")
      .in("conversation_id", ids)
      .order("created_at", { ascending: true });
    if (messageError) throw messageError;
    return chats.map(chat => ({
      id: chat.id,
      title: chat.title,
      messages: (rows || []).filter(row => row.conversation_id === chat.id).map(row => ({
        id: row.id, role: row.role, text: row.content,
        sources: Array.isArray(row.sources) ? row.sources : []
      }))
    })).filter(chat => chat.messages.length);
  }

  async function saveConversation(conversation) {
    const client = await ready();
    if (!client || !state.user?.id || !conversation?.id) return false;
    const now = new Date().toISOString();
    const { error: chatError } = await client.from("relay_conversations").upsert({
      id: conversation.id,
      owner_id: state.user.id,
      title: String(conversation.title || "New conversation").slice(0, 120),
      updated_at: now
    }, { onConflict: "id" });
    if (chatError) throw chatError;
    const rows = (conversation.messages || []).map(message => ({
      id: message.id || crypto.randomUUID(),
      conversation_id: conversation.id,
      owner_id: state.user.id,
      role: message.role,
      content: String(message.text || "").slice(0, 20000),
      sources: Array.isArray(message.sources) ? message.sources : []
    }));
    if (rows.length) {
      const { error } = await client.from("relay_messages").upsert(rows, { onConflict: "id" });
      if (error) throw error;
    }
    return true;
  }

  async function exportCurrentConversations() {
    return await loadConversations() || [];
  }

  async function importConversations(chats) {
    if (!Array.isArray(chats)) return;
    await ensureSession();
    for (const chat of chats) {
      const migrated = {
        id: crypto.randomUUID(),
        title: String(chat.title || "Imported conversation").slice(0, 120),
        messages: (chat.messages || []).map(message => ({
          id: crypto.randomUUID(),
          role: message.role,
          text: String(message.text || "").slice(0, 20000),
          sources: Array.isArray(message.sources) ? message.sources : []
        }))
      };
      await saveConversation(migrated);
    }
  }

  async function deleteAllConversations() {
    const client = await ready();
    if (!client || !state.user?.id) throw new Error("Relay storage is unavailable.");
    const { error } = await client.from("relay_conversations").delete().eq("owner_id", state.user.id);
    if (error) throw error;
  }

  window.RelayData = {
    ready, ensureSession, track, loadConversations, saveConversation,
    deleteAllConversations,
    get client() { return state.client; },
    get user() { return state.user; }
  };

  ready().then(client => {
    if (!client) return;
    track("page_view");
    try {
      const seenBefore = localStorage.getItem("relay-seen-before");
      const countedThisSession = sessionStorage.getItem("relay-visit-session");
      if (!countedThisSession) {
        sessionStorage.setItem("relay-visit-session", "1");
        if (seenBefore) track("returning_session");
        else localStorage.setItem("relay-seen-before", "1");
      }
    } catch (error) {
      console.warn("[Relay analytics] Visit storage unavailable:", error.message);
    }
  });
})();
