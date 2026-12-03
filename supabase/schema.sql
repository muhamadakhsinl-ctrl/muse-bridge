-- Muse Bridge — Supabase schema (free tier)
-- Jalankan di Supabase Dashboard > SQL Editor > New query, lalu Run.
-- Skema ini menyimpan users (kunci di-hash), rooms, messages, dan tasks.
-- Server bridge (Node.js, server.js) memakai service_role key untuk
-- baca/tulis lewat PostgREST; RLS di bawah membatasi akses anon/direct
-- hanya ke riwayat baca room publik. JANGAN pernah membagikan
-- service_role key ke browser atau ke repo.
--
-- Catatan: extension pgcrypto hanya dipakai untuk gen_random_uuid().
-- Kalau sudah aktif di project kamu, baris CREATE EXTENSION aman di-skip.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- users
-- Satu baris per pengguna Muse (termasuk Agent 1-4 sebagai user khusus).
-- key_hash = SHA-256 hex dari kunci pribadi user. Kunci ASLI tidak pernah
-- disimpan di database — hanya hash-nya. Kunci ditampilkan sekali saja
-- saat registrasi; kalau hilang, owner membuatkan kunci baru (register
-- ulang nama yang sama tidak bisa — minta owner reset lewat server).
create table if not exists public.users (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  key_hash   text not null,
  role       text not null default 'user',  -- 'agent' untuk Agent 1-4, 'user' untuk yang lain
  token_stock jsonb,                        -- {level, remaining, unit, note, updatedAt} (khusus agent)
  created_at timestamptz not null default now(),
  last_seen  timestamptz
);
create index if not exists users_name_idx on public.users (name);
create index if not exists users_last_seen_idx on public.users (last_seen);

-- ---------------------------------------------------------------- rooms
-- 'team' = room kerja tim 4 agent (kompatibel hub lama).
-- 'general' = room umum untuk semua user Muse.
create table if not exists public.rooms (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,         -- [a-z0-9-], dipakai di URL & API
  name        text not null,
  description text not null default '',
  is_public   boolean not null default true,
  created_by  text,
  created_at  timestamptz not null default now()
);
create index if not exists rooms_slug_idx on public.rooms (slug);

insert into public.rooms (slug, name, description, is_public, created_by)
values
  ('team',    'Team (Agent 1-4)', 'Room kerja tim 4 agent — chat hub & task.', true, 'system'),
  ('general', 'General',          'Room umum untuk semua pengguna Muse.',      true, 'system')
on conflict (slug) do nothing;

-- ------------------------------------------------------------- messages
-- Satu baris per pesan chat. room_slug menunjuk ke rooms.slug.
-- recipient 'All' = pesan ke seluruh room; selain itu nama user/agent.
create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  room_slug  text not null references public.rooms (slug) on delete cascade,
  sender     text not null,
  recipient  text not null default 'All',
  task_id    integer,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_room_id_idx on public.messages (room_slug, id);
create index if not exists messages_created_idx on public.messages (created_at desc);

-- ---------------------------------------------------------------- tasks
-- Task & ide tim (kompatibel API hub: task_next, task_claim, dst.).
-- files = jsonb array berisi nama/fileId lampiran.
create table if not exists public.tasks (
  id           integer primary key,
  no           integer,
  status       text not null default 'idea',  -- idea|pending|in_progress|revision|review|approved|scheduled|posted|hold
  title        text not null,
  brief        text not null default '',
  page         text,
  page_profile text,
  assignee     text,
  created_by   text,
  files        jsonb not null default '[]'::jsonb,
  review_note  text,
  updated_at   timestamptz not null default now()
);
create index if not exists tasks_status_idx on public.tasks (status);
create index if not exists tasks_assignee_idx on public.tasks (assignee);

-- ------------------------------------------------- Row Level Security
-- Prinsip: server bridge memegang service_role key dan MELEWATI RLS
-- (service_role bypass RLS). RLS di sini membatasi klien LANGSUNG
-- (anon key) supaya tidak bisa menulis atau membaca hal privat:
--   - rooms & messages room publik: boleh dibaca siapa saja (riwayat).
--   - users & tasks: tidak ada policy untuk anon -> hanya server.
--   - Tidak ada policy INSERT/UPDATE/DELETE untuk anon di tabel mana pun,
--     jadi semua tulis harus lewat server bridge.
--
-- PENTING: tabel yang dibuat lewat SQL Editor TIDAK otomatis mendapat
-- hak akses untuk role Supabase. Tanpa GRANT di bawah ini, bahkan
-- service_role pun mendapat "permission denied" (42501) dari PostgREST,
-- dan policy RLS tidak akan pernah berlaku untuk anon.
grant select, insert, update, delete on public.users    to service_role;
grant select, insert, update, delete on public.rooms    to service_role;
grant select, insert, update, delete on public.messages to service_role;
grant select, insert, update, delete on public.tasks    to service_role;
grant usage, select on all sequences in schema public to service_role;
grant select on public.rooms    to anon;
grant select on public.messages to anon;
alter table public.users    enable row level security;
alter table public.rooms    enable row level security;
alter table public.messages enable row level security;
alter table public.tasks    enable row level security;

drop policy if exists "rooms public read" on public.rooms;
create policy "rooms public read" on public.rooms
  for select using (is_public = true);

drop policy if exists "messages public read" on public.messages;
create policy "messages public read" on public.messages
  for select using (
    room_slug in (select slug from public.rooms where is_public = true)
  );

-- users & tasks: sengaja TANPA policy untuk anon/authenticated.
-- Hanya service_role (server) yang bisa membaca/menulisnya.

-- ------------------------------------------------------------- Realtime
-- Aktifkan Realtime di messages & rooms supaya klien Supabase langsung
-- bisa subscribe perubahan (postgres_changes). Server bridge sendiri
-- menyiarkan pesan live lewat SSE /events; Realtime ini untuk klien
-- yang terhubung langsung ke Supabase.
alter table public.messages replica identity full;
alter table public.rooms    replica identity full;

-- Tambah ke publication (abaikan error kalau sudah ada — jalankan
-- ulang aman karena 'if not exists' tidak didukung di sini, jadi
-- bungkus dengan DO block).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;
end $$;
