# Relay guest history and traction analytics setup

This branch adds cloud-saved conversations for guest and permanent users, minimal product-use events, and a private founder metrics page. It does not deploy itself to the live site or change `main`.

## 1. Apply the Supabase migration

In the Supabase project used by Relay:

1. Open **SQL Editor**.
2. Open `supabase/migrations/20270101_relay_guest_history_analytics.sql` from this branch.
3. Run the full migration once.
4. Confirm the tables `relay_conversations`, `relay_messages`, and `relay_events` exist.

The migration enables row-level security. Conversations and messages are restricted to their owner. Client analytics events can be inserted for the current identity; clients cannot read other visitors' events.

## 2. Enable guest sessions

In Supabase Dashboard, open **Authentication → Sign In / Providers** and enable **Anonymous Sign-Ins**.

Guest sessions let visitors use Relay without an email/password. Their data is tied to the browser's stored Supabase session; signing out, clearing site data, or switching devices can make that guest identity inaccessible. Encourage visitors to link an email/password from Account settings if they want durable access.

Review Supabase's anonymous sign-in rate limits and enable CAPTCHA/Turnstile before promoting the app broadly. Anonymous identities are stored in Supabase Auth and are not automatically deleted.

## 3. Configure Vercel environment variables

The existing chat configuration still needs:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEY`

For the private traction dashboard, add these **server-side only**:

- `SUPABASE_SERVICE_ROLE_KEY` — the Supabase service-role/secret key. Never add this to browser code, a public file, or a `NEXT_PUBLIC_` / `VITE_` variable.
- `RELAY_ADMIN_EMAIL` — the exact email address of the founder account allowed to view analytics.

The API verifies the caller's Supabase access token and checks the account email against `RELAY_ADMIN_EMAIL` before using the service key. It returns aggregate counts only, not message content or visitor email addresses.

After adding the variables, redeploy the Vercel project.

## 4. Test the preview before merging

Use the Vercel preview deployment for this branch:

1. Open Relay in a private/incognito browser window.
2. Send a short test message without creating an account.
3. Refresh the page. Confirm the conversation is restored.
4. Open Account settings and create an account. If email confirmation is enabled, follow the confirmation flow.
5. Sign out and sign back in. Confirm the account's saved conversations remain.
6. Open `/traction.html` and sign in with the configured founder account.
7. Confirm non-founder accounts receive an authorization error.

Do not use real customer confidential information for initial tests. Use test prompts and test accounts.

## 5. What the metrics mean

The dashboard reports the last 30 days:

- **Unique visitors:** distinct Supabase identities that generated events.
- **Activated visitors:** identities that received at least one successful AI response.
- **Returning visitors:** identities seen on a later visit from the same stored browser identity.
- **Completed conversations:** successful AI responses.
- **Research/draft uses:** mode-selection counts.

These are product-use signals, not customers, revenue, or proof of product-market fit. Guest identities may be counted separately if someone clears browser data or uses another device. For accelerator applications, report the measurement window and definitions, and separately track real business interviews, active business workspaces, repeat business users, pilots, paid conversions, and revenue.

## Privacy and retention

Relay displays a notice that conversations are saved to the user's private workspace and that analytics record usage counts and feature type rather than message text. Users can delete their saved conversations from Account settings. The current analytics event schema intentionally excludes prompts, responses, email addresses, and names. Set a reasonable retention policy for guest accounts and events before scaling.
