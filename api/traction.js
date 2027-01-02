// Founder-only aggregate product analytics. Requires SUPABASE_SERVICE_ROLE_KEY and RELAY_ADMIN_EMAIL.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const adminEmail = String(process.env.RELAY_ADMIN_EMAIL || "").trim().toLowerCase();
  if (!url || !anonKey || !serviceKey || !adminEmail) {
    return res.status(503).json({
      error: "Founder analytics is not configured. Set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, and RELAY_ADMIN_EMAIL in Vercel."
    });
  }

  const token = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) return res.status(401).json({ error: "Sign in with the founder account to continue." });

  try {
    const identityResponse = await fetch(url + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + token }
    });
    if (!identityResponse.ok) return res.status(401).json({ error: "Your session is invalid or expired. Sign in again." });
    const user = await identityResponse.json();
    if (!user.email || String(user.email).toLowerCase() !== adminEmail || user.is_anonymous) {
      return res.status(403).json({ error: "This account is not authorized to view founder analytics." });
    }

    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const query = new URLSearchParams({
      select: "event_name,visitor_id,metadata,created_at",
      created_at: "gte." + since,
      order: "created_at.desc",
      limit: "10000"
    });
    const eventsResponse = await fetch(url + "/rest/v1/relay_events?" + query.toString(), {
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey }
    });
    if (!eventsResponse.ok) {
      const detail = await eventsResponse.text();
      console.error("[Relay traction] Supabase query failed:", detail);
      return res.status(502).json({ error: "Could not load analytics. Check the migration and Supabase configuration." });
    }
    const events = await eventsResponse.json();
    const visitors = new Set(events.map(event => event.visitor_id));
    const activated = new Set(events.filter(event => event.event_name === "agent_activated").map(event => event.visitor_id));
    const returning = new Set(events.filter(event => event.event_name === "returning_session").map(event => event.visitor_id));
    const completed = events.filter(event => event.event_name === "conversation_completed").length;
    const researchUses = events.filter(event => event.event_name === "feature_used" && event.metadata?.mode === "research").length;
    const draftUses = events.filter(event => event.event_name === "feature_used" && event.metadata?.mode === "draft").length;
    return res.status(200).json({
      window_days: 30,
      unique_visitors: visitors.size,
      activated_visitors: activated.size,
      returning_visitors: returning.size,
      completed_conversations: completed,
      activation_rate: visitors.size ? Math.round((activated.size / visitors.size) * 1000) / 10 : 0,
      research_uses: researchUses,
      draft_uses: draftUses,
      event_limit_reached: events.length === 10000
    });
  } catch (error) {
    console.error("[Relay traction] Unexpected error:", error);
    return res.status(500).json({ error: "Could not load founder analytics." });
  }
};
