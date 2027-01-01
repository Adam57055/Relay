// Authenticated Relay memory endpoint. All access is scoped by Supabase RLS.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  const authorization = req.headers.authorization || '';
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!supabaseUrl || !supabaseKey) return res.status(503).json({ error: 'Supabase is not configured.' });
  if (!token) return res.status(401).json({ error: 'Sign in to use account memory.' });

  const headers = { apikey: supabaseKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  try {
    const userResponse = await fetch(supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', { headers });
    if (!userResponse.ok) return res.status(401).json({ error: 'Your session is invalid. Sign in again.' });
    const user = await userResponse.json();
    if (!user?.id) return res.status(401).json({ error: 'Could not verify your account.' });

    const endpoint = supabaseUrl.replace(/\/$/, '') + '/rest/v1/relay_memory?select=memory_text,recent_context,updated_at';
    if (req.method === 'GET') {
      const response = await fetch(endpoint, { headers });
      const data = await response.json().catch(() => []);
      if (!response.ok) throw new Error(data?.message || 'Could not load Relay memory.');
      return res.status(200).json(data[0] || { memory_text: '', recent_context: [], updated_at: null });
    }

    let body = req.body || {};
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const memoryText = typeof body.memory_text === 'string' ? body.memory_text.slice(0, 12000) : '';
    const recentContext = Array.isArray(body.recent_context) ? body.recent_context.slice(-20).map(item => ({
      role: item?.role === 'assistant' ? 'assistant' : 'user',
      text: String(item?.text || '').slice(0, 3000),
      created_at: item?.created_at || new Date().toISOString()
    })).filter(item => item.text) : [];
    const response = await fetch(supabaseUrl.replace(/\/$/, '') + '/rest/v1/relay_memory?on_conflict=owner_id', {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ owner_id: user.id, memory_text: memoryText, recent_context: recentContext, updated_at: new Date().toISOString() })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.message || data?.details || 'Could not save Relay memory.');
    return res.status(200).json({ ok: true, updated_at: data?.[0]?.updated_at || new Date().toISOString() });
  } catch (error) {
    console.error('[Relay memory]', error.message);
    return res.status(502).json({ error: error.message || 'Relay memory is temporarily unavailable.' });
  }
};
