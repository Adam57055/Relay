// Vercel serverless function. Set GEMINI_API_KEY in Vercel Project Settings.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "The server is missing GEMINI_API_KEY." });
  }

  const body = req.body || {};
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const mode = body.mode === "draft" ? "draft" : "research";
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];

  if (!message) return res.status(400).json({ error: "Please enter a message." });
  if (message.length > 12000) return res.status(400).json({ error: "Message is too long." });

  const systemInstruction = mode === "research"
    ? [
        "You are Relay, an AI research and business outreach assistant.",
        "Research the user's request using Google Search grounding when current facts, companies, people, funding, hiring, market information, or sources are relevant.",
        "Be transparent about uncertainty. Never invent companies, people, contact details, funding, employee counts, or sources.",
        "Distinguish verified facts from reasonable inferences. Include dates when useful and explain why each finding matters.",
        "For lead discovery, ask for missing targeting details only when essential. Otherwise make reasonable assumptions and state them.",
        "Do not claim that an email was sent, a lead was saved, or an external action was completed unless an available integration actually performed it.",
        "Write clear, practical answers. For outreach, draft personalized messages but never send them."
      ].join(" ")
    : [
        "You are Relay, an AI business writing and strategy assistant.",
        "Help draft, refine, and plan marketing, sales, and customer outreach content.",
        "Use only details supplied in the conversation; do not fabricate facts, metrics, testimonials, or business claims.",
        "Do not claim to have sent messages, saved leads, or completed external actions.",
        "Return polished, practical output with concise explanations when helpful."
      ].join(" ");

  const contents = [];
  for (const item of history) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.text !== "string") continue;
    contents.push({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.text.slice(0, 12000) }]
    });
  }
  contents.push({ role: "user", parts: [{ text: message }] });

  const payload = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: mode === "research" ? 0.35 : 0.7,
      maxOutputTokens: 4096
    }
  };

  if (mode === "research") payload.tools = [{ google_search: {} }];

  try {
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(payload)
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const upstreamMessage = data?.error?.message || "The AI provider rejected the request.";
      return res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502)
        .json({ error: upstreamMessage });
    }

    const candidate = data?.candidates?.[0];
    const text = (candidate?.content?.parts || [])
      .map(part => typeof part.text === "string" ? part.text : "")
      .join("\n")
      .trim();

    if (!text) return res.status(502).json({ error: "The AI provider returned no text." });

    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const seen = new Set();
    const sources = [];
    for (const chunk of chunks) {
      const web = chunk?.web;
      if (!web?.uri || !/^https?:\/\//i.test(web.uri) || seen.has(web.uri)) continue;
      seen.add(web.uri);
      sources.push({ title: web.title || web.uri, uri: web.uri });
    }

    return res.status(200).json({ text, sources });
  } catch (error) {
    return res.status(502).json({ error: "Could not reach the AI provider. Please try again." });
  }
};
