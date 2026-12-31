-- One schema for both databases: PGlite on a laptop, Supabase Postgres online.
create extension if not exists vector;

create table if not exists kb_chunks (
  id         text primary key,
  position   int  not null,
  path       text not null,            -- heading path, shown to the user as the source
  body       text not null,
  questions  text not null default '', -- likely questions: used for search only, never sent with an answer
  embedding  vector(768),
  tsv        tsvector generated always as (
    setweight(to_tsvector('english', path), 'A') ||
    setweight(to_tsvector('english', questions), 'B') ||
    setweight(to_tsvector('english', body), 'C')
  ) stored
);
create index if not exists kb_chunks_tsv on kb_chunks using gin (tsv);

create table if not exists users (
  id         uuid primary key default gen_random_uuid(),
  token_hash text unique not null,     -- only a hash: a leaked table cannot be used to sign in
  created_at timestamptz not null default now()
);

create table if not exists conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  title      text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conversations_user on conversations (user_id, updated_at desc);

create table if not exists messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null,
  topic           text,                -- assistant rows: which dashboard category the question was
  outcome         text check (outcome in ('answered', 'partial', 'not_in_kb', 'small_talk', 'contact', 'blocked', 'error')),
  sources         jsonb not null default '[]',
  checks          jsonb not null default '{}',
  created_at      timestamptz not null default clock_timestamp()
);
create index if not exists messages_conversation on messages (conversation_id, created_at);

-- Every model call is one row, so cost can be added up by stage, by query or by conversation.
create table if not exists llm_calls (
  id              bigint generated always as identity primary key,
  conversation_id uuid references conversations(id) on delete cascade,
  message_id      uuid references messages(id) on delete cascade,  -- the reply this call helped produce
  stage           text not null,
  model           text not null,
  input_tokens    int  not null,
  output_tokens   int  not null,
  estimated       boolean not null default false,  -- true when the API returned no token count
  cost_usd        numeric(12, 8) not null,
  latency_ms      int  not null,
  created_at      timestamptz not null default now()
);
create index if not exists llm_calls_message on llm_calls (message_id);
create index if not exists llm_calls_conversation on llm_calls (conversation_id);
create index if not exists llm_calls_created on llm_calls (created_at);

-- Supabase also exposes tables over a public API. RLS with no policies closes that door:
-- only this app's server, which connects directly, can read or write.
alter table kb_chunks     enable row level security;
alter table users         enable row level security;
alter table conversations enable row level security;
alter table messages      enable row level security;
alter table llm_calls     enable row level security;

-- Resume to jobs. The resume file and its text are never stored, only this short profile.
create table if not exists profiles (
  user_id    uuid primary key references users(id) on delete cascade,
  profile    jsonb not null,
  updated_at timestamptz not null default now()
);
alter table profiles enable row level security;
alter table messages add column if not exists attachment jsonb;                  -- file type and size only
alter table messages add column if not exists jobs jsonb not null default '[]';  -- the job cards under a reply
alter table messages drop constraint if exists messages_outcome_check;
alter table messages add constraint messages_outcome_check
  check (outcome in ('answered', 'partial', 'not_in_kb', 'small_talk', 'contact', 'blocked', 'error', 'jobs', 'no_jobs'));

-- Feedback and sentiment. Two columns, so the AI's guess can never replace what a person said.
alter table messages add column if not exists feedback text check (feedback in ('happy', 'neutral', 'not_happy'));
alter table messages add column if not exists feedback_at timestamptz;
alter table messages add column if not exists sentiment text check (sentiment in ('happy', 'neutral', 'not_happy'));
alter table messages add column if not exists sentiment_reason text;
alter table messages add column if not exists judged_at timestamptz;              -- when the AI last took this reply to judge
alter table messages add column if not exists judge_tries int not null default 0;
create index if not exists messages_created on messages (created_at);

-- Deleting a chat must not delete what it cost. Otherwise the totals are wrong, and deleting chats would reset the daily limit.
alter table llm_calls drop constraint if exists llm_calls_conversation_id_fkey;
alter table llm_calls add constraint llm_calls_conversation_id_fkey foreign key (conversation_id) references conversations(id) on delete set null;
alter table llm_calls drop constraint if exists llm_calls_message_id_fkey;
alter table llm_calls add constraint llm_calls_message_id_fkey foreign key (message_id) references messages(id) on delete set null;

-- The Gemini key allows 30 requests a minute, and refused requests seem to count too, so trying again makes a busy minute worse.
-- Instead every request takes a slot first. One queue in the database works for all copies of the app at once.
create table if not exists gemini_slots (at timestamptz not null);
alter table gemini_slots add column if not exists id bigint generated always as identity;
create index if not exists gemini_slots_at on gemini_slots (at);
alter table gemini_slots enable row level security;
drop function if exists take_gemini_slot(int, int);

-- Books several slots together: all of them, or none if the last one is further away than the caller will wait.
-- A new message books its whole answer. If each step queued alone, a crowd would use every slot on first steps and nobody would finish.
-- A slot blocks 63 seconds, not 60, because a booked call can start a moment late.
create or replace function take_gemini_slots(how_many int, per_minute int, patience_ms int) returns table (slot bigint, wait_ms int) language plpgsql set search_path = public, pg_temp as $$
declare
  free_at timestamptz;
  taken bigint[] := '{}';
  one bigint;
begin
  perform pg_advisory_xact_lock(30060);
  delete from gemini_slots where at < clock_timestamp() - interval '2 minutes';
  for i in 1..how_many loop
    free_at := null;
    select s.at + interval '63 seconds' into free_at from gemini_slots s order by s.at desc offset per_minute - 1 limit 1;
    free_at := greatest(coalesce(free_at, clock_timestamp()), clock_timestamp());
    if free_at > clock_timestamp() + patience_ms * interval '1 millisecond' then
      delete from gemini_slots s where s.id = any (taken);
      return;
    end if;
    insert into gemini_slots (at) values (free_at) returning id into one;
    taken := taken || one;
  end loop;
  return query select s.id, greatest(0, ceil(extract(epoch from s.at - clock_timestamp()) * 1000))::int from gemini_slots s where s.id = any (taken) order by s.at, s.id;
end $$;
revoke all on function take_gemini_slots(int, int, int) from public;
-- Supabase gives its public API roles every new function, so take it back from them by name.
do $$ declare r text; begin
  for r in select rolname from pg_roles where rolname in ('anon', 'authenticated') loop
    execute format('revoke all on function take_gemini_slots(int, int, int) from %I', r);
  end loop;
end $$;

-- Message limits. Counted here and not from the messages table, so deleting a chat does not give new messages.
-- Adding one and reading the total is a single step, so many requests at the same moment cannot slip through together.
create table if not exists message_counts (
  who    text not null,               -- a user id, or a hash of the visitor's address
  starts timestamptz not null,
  period text not null check (period in ('minute', 'day')),
  n      int not null default 1,
  primary key (who, period, starts)
);
create index if not exists message_counts_starts on message_counts (starts);
alter table message_counts enable row level security;

-- The dashboard and the sentiment judge start from the newest chats instead of reading all of them.
create index if not exists conversations_updated on conversations (updated_at desc);

-- People who asked the team to contact them. This is the only table that holds a name and a phone number, typed in for this purpose.
-- It is never sent to the AI and never shown on the open dashboard. Asking again with the same number updates the row.
create table if not exists enquiries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  name       text not null,
  phone      text not null,
  interest   text not null,
  note       text not null default '',
  status     text not null default 'new' check (status in ('new', 'done')),
  created_at timestamptz not null default now(),
  unique (user_id, phone)
);
alter table enquiries enable row level security;
