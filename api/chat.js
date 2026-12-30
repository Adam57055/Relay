// Vercel serverless function using Google's Gemini Interactions API.
// Configure GEMINI_API_KEY in Vercel Project Settings -> Environment Variables.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "The server is missing GEMINI_API_KEY." });

  const body = req.body || {};
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const mode = body.mode === "draft" ? "draft" : "research";
  const previousInteractionId = typeof body.previousInteractionId === "string"
    ? body.previousInteractionId
    : "";

  if (!message) return res.status(400).json({ error: "Please enter a message." });
  if (message.length > 12000) return res.status(400).json({ error: "Message is too long." });

  const systemInstruction = mode === "research"
    ? [
        "You are Relay, an AI research and business outreach assistant.",
        "Use Google Search for current facts, companies, people, funding, hiring, market information, and sources when relevant.",
        "Be transparent about uncertainty. Never invent companies, people, contact details, funding, employee counts, or sources.",
        "Distinguish verified facts from reasonable inferences. Include dates when useful and explain why each finding matters.",
        "For lead discovery, ask for missing targeting details only when essential. Otherwise make reasonable assumptions and state them.",
        "Do not claim that an email was sent, a lead was saved, or an external action was completed unless an available integration actually performed it.",
        "Draft personalized messages but never send them."
      ].join(" ")
    : [
        "You are Relay, an AI business writing and strategy assistant.",
        "Help draft, refine, and plan marketing, sales, and customer outreach content.",
        "Use only details supplied in the conversation; do not fabricate facts, metrics, testimonials, or business claims.",
        "Do not claim to have sent messages, saved leads, or completed external actions.",
        "Return polished, practical output with concise explanations when helpful."
      ].join(" ");

  const payload = {
    model: "gemini-3.5-flash-lite",
    input: message,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: mode === "research" ? "medium" : "low",
      max_output_tokens: 4096
    }
  };

  // Let Gemini manage conversation history and tool-call state server-side.
  if (previousInteractionId) payload.previous_interaction_id = previousInteractionId;
  if (mode === "research") payload.tools = [{ type: "google_search" }];

  try {
    const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(payload)
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const providerMessage = data?.error?.message || data?.message || "The AI provider rejected the request.";
      return res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502)
        .json({ error: providerMessage });
    }

    const steps = Array.isArray(data.steps) ? data.steps : [];
    const outputParts = [];
    const sources = [];
    const seen = new Set();

    function addSource(title, uri) {
      if (typeof uri !== "string" || !/^https?:\/\//i.test(uri) || seen.has(uri)) return;
      seen.add(uri);
      sources.push({ title: title || uri, uri });
    }

    for (const step of steps) {
      if (step?.type === "google_search_result" && Array.isArray(step.result)) {
        for (const result of step.result) addSource(result.title, result.url);
      }

      if (step?.type !== "model_output") continue;
      if (!Array.isArray(step.content)) continue;

      for (const part of step.content) {
        if (part?.type !== "text") continue;
        if (typeof part.text === "string") outputParts.push(part.text);
        if (Array.isArray(part.annotations)) {
          for (const annotation of part.annotations) {
            if (annotation?.type === "url_citation") addSource(annotation.title, annotation.url);
          }
        }
      }
    }

    const responseText = (data.output_text || outputParts.join("\n")).trim();
    if (!responseText) return res.status(502).json({ error: "Gemini returned no text. Please try again." });

    return res.status(200).json({
      text: responseText,
      sources,
      interactionId: data.id || null
    });
  } catch {
    return res.status(502).json({ error: "Could not reach Gemini. Please try again." });
  }
};
