(() => {
  const $ = selector => document.querySelector(selector);
  let client = null;
  let session = null;
  async function initialize() {
    const configResponse = await fetch("/api/supabase-config", { cache: "no-store" });
    const config = await configResponse.json();
    if (!configResponse.ok) throw new Error(config.error || "Supabase configuration unavailable.");
    client = window.supabase.createClient(config.url, config.key);
    const { data } = await client.auth.getSession();
    session = data.session;
    if (session) await loadMetrics();
  }
  async function loadMetrics() {
    if (!session?.access_token) return;
    $("#refresh-status").textContent = "Loading aggregate metrics…";
    const response = await fetch("/api/traction", {
      headers: { Authorization: "Bearer " + session.access_token },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load metrics.");
    const values = {
      "#visitors": data.unique_visitors,
      "#activated": data.activated_visitors,
      "#returning": data.returning_visitors,
      "#completed": data.completed_conversations,
      "#rate": data.activation_rate + "%",
      "#research": data.research_uses,
      "#draft": data.draft_uses
    };
    Object.entries(values).forEach(([selector, value]) => $(selector).textContent = value);
    $("#login").hidden = true;
    $("#dashboard").hidden = false;
    $("#refresh-status").textContent = data.event_limit_reached
      ? "Showing the newest 10,000 events; increase server-side aggregation if this limit is reached."
      : "Updated " + new Date().toLocaleTimeString();
  }
  $("#login-form").addEventListener("submit", async event => {
    event.preventDefault();
    $("#status").textContent = "Signing in…";
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: $("#email").value.trim(),
        password: $("#password").value
      });
      if (error) throw error;
      session = data.session;
      await loadMetrics();
    } catch (error) {
      $("#status").textContent = error.message || "Sign-in failed.";
    }
  });
  $("#refresh").addEventListener("click", () => loadMetrics().catch(error => $("#refresh-status").textContent = error.message));
  $("#logout").addEventListener("click", async () => {
    await client?.auth.signOut();
    session = null;
    $("#dashboard").hidden = true;
    $("#login").hidden = false;
    $("#status").textContent = "Signed out.";
  });
  initialize().catch(error => $("#status").textContent = error.message);
})();
