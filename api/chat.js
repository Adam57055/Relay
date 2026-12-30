// Vercel serverless function using Groq's OpenAI-compatible Chat Completions API.
// Configure GROQ_API_KEY in Vercel Project Settings -> Environment Variables.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed.' }); }
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'The server is missing GROQ_API_KEY. Add it to Vercel environment variables and redeploy.' });
  const body = req.body || {};
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const mode = body.mode === 'draft' ? 'draft' : 'research';
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
  if (!message) return res.status(400).json({ error: 'Please enter a message.' });
  if (message.length > 12000) return res.status(400).json({ error: 'Message is too long.' });
  const systemInstruction = mode === 'research'
    ? 'You are Relay, an AI research and business outreach assistant. Use the browser_search tool to research current facts, companies, people, funding, hiring, market information, and sources. Be transparent about uncertainty. Never invent companies, people, contact details, funding, employee counts, or sources. Distinguish verified facts from reasonable inferences. Include dates when useful and explain why each finding matters. Ask for missing targeting details only when essential. Never claim an email was sent or a lead was saved unless an integration actually did it. Draft personalized messages but never send them. Include citations from browser search in your answer.'
    : 'You are Relay, an AI business writing and strategy assistant. Help draft, refine, and plan marketing, sales, and customer outreach content. Use only details supplied in the conversation; do not fabricate facts, metrics, testimonials, or business claims. Never claim to have sent messages, saved leads, or completed external actions. Return polished, practical output.';
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const item of history) {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.text !== 'string') continue;
    const text = item.text.trim().slice(0, 12000);
    if (text) messages.push({ role: item.role, content: text });
  }
  messages.push({ role: 'user', content: message });
  const payload = { model: 'openai/gpt-oss-20b', messages, max_completion_tokens: 4096, reasoning_effort: 'low', stream: false };
  if (mode === 'research') { payload.tools = [{ type: 'browser_search' }]; payload.tool_choice = 'required'; }
  try {
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify(payload)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const providerMessage = data && data.error && data.error.message ? data.error.message : 'Groq rejected the request.';
      if (upstream.status === 429) return res.status(429).json({ error: 'Groq free-tier rate or token limit reached. Wait for it to reset, then try again. Check your limits in the Groq console.' });
      if (upstream.status === 401 || upstream.status === 403) return res.status(upstream.status).json({ error: 'Groq authentication failed. Check that GROQ_API_KEY is valid and enabled in Vercel.' });
      return res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502).json({ error: providerMessage });
    }
    const answer = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof answer !== 'string' || !answer.trim()) return res.status(502).json({ error: 'Groq returned an empty response. Please try again.' });
    return res.status(200).json({ text: answer.trim(), sources: [] });
  } catch (error) {
    return res.status(502).json({ error: 'Could not reach Groq. Please try again.' });
  }
}