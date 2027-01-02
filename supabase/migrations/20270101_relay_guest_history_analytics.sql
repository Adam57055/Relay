-- Relay guest sessions, cloud conversation history, and privacy-conscious product analytics.
-- Run once in the Supabase SQL Editor. Existing relay_memory remains unchanged.

create table if not exists public.relay_conversations (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists relay_conversations_owner_updated_idx
  on public.relay_conversations (owner_id, updated_at desc);

create table if not exists public.relay_messages (
  id uuid primary key,
  conversation_id uuid not null references public.relay_conversations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) <= 20000),
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists relay_messages_conversation_created_idx
  on public.relay_messages (conversation_id, created_at);

create table if not exists public.relay_events (
  id bigint generated always as identity primary key,
  visitor_id uuid not null references auth.users(id) on delete cascade,
  event_name text not null check (event_name in (
    'page_view', 'returning_session', 'agent_activated',
    'conversation_completed', 'feature_used'
  )),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists relay_events_created_idx on public.relay_events (created_at desc);
create index if not exists relay_events_visitor_event_idx on public.relay_events (visitor_id, event_name);

alter table public.relay_conversations enable row level security;
alter table public.relay_messages enable row level security;
alter table public.relay_events enable row level security;

drop policy if exists "Owners can read their conversations" on public.relay_conversations;
create policy "Owners can read their conversations" on public.relay_conversations
  for select to authenticated using ((select auth.uid()) = owner_id);
drop policy if exists "Owners can create their conversations" on public.relay_conversations;
create policy "Owners can create their conversations" on public.relay_conversations
  for insert to authenticated with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners can update their conversations" on public.relay_conversations;
create policy "Owners can update their conversations" on public.relay_conversations
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
drop policy if exists "Owners can delete their conversations" on public.relay_conversations;
create policy "Owners can delete their conversations" on public.relay_conversations
  for delete to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists "Owners can read their messages" on public.relay_messages;
create policy "Owners can read their messages" on public.relay_messages
  for select to authenticated using (
    (select auth.uid()) = owner_id and exists (
      select 1 from public.relay_conversations c
      where c.id = conversation_id and c.owner_id = (select auth.uid())
    )
  );
drop policy if exists "Owners can create their messages" on public.relay_messages;
create policy "Owners can create their messages" on public.relay_messages
  for insert to authenticated with check (
    (select auth.uid()) = owner_id and exists (
      select 1 from public.relay_conversations c
      where c.id = conversation_id and c.owner_id = (select auth.uid())
    )
  );
drop policy if exists "Owners can update their messages" on public.relay_messages;
create policy "Owners can update their messages" on public.relay_messages
  for update to authenticated using (
    (select auth.uid()) = owner_id and exists (
      select 1 from public.relay_conversations c
      where c.id = conversation_id and c.owner_id = (select auth.uid())
    )
  ) with check (
    (select auth.uid()) = owner_id and exists (
      select 1 from public.relay_conversations c
      where c.id = conversation_id and c.owner_id = (select auth.uid())
    )
  );
drop policy if exists "Owners can delete their messages" on public.relay_messages;
create policy "Owners can delete their messages" on public.relay_messages
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Visitors can submit events only for their own Supabase Auth identity.
-- No client-side SELECT policy is provided; aggregate analytics use a server-only key.
drop policy if exists "Visitors can submit their own events" on public.relay_events;
create policy "Visitors can submit their own events" on public.relay_events
  for insert to authenticated with check ((select auth.uid()) = visitor_id);
drop policy if exists "Visitors can read their own events" on public.relay_events;
create policy "Visitors can read their own events" on public.relay_events
  for select to authenticated using ((select auth.uid()) = visitor_id);

grant select, insert, update, delete on public.relay_conversations to authenticated;
grant select, insert, update, delete on public.relay_messages to authenticated;
grant insert, select on public.relay_events to authenticated;
grant usage, select on sequence public.relay_events_id_seq to authenticated;
