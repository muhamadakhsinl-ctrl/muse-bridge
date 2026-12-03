// Supabase backend untuk Muse Bridge — PostgREST via fetch bawaan Node.
// Tanpa dependensi: tidak memakai @supabase/supabase-js.
// Server memakai SERVICE key (melewati RLS). Jangan pernah mengekspos
// service key ke browser — chat UI bicara ke server bridge, bukan
// langsung ke Supabase.
//
// Env:
//   SUPABASE_URL          mis. https://xyzcompany.supabase.co
//   SUPABASE_SERVICE_KEY  service_role key (rahasia, server saja)
//   SUPABASE_ANON_KEY     anon public key (untuk klien langsung; server
//                         tidak membutuhkannya, tapi didokumentasikan)
// Tanpa SUPABASE_URL + SUPABASE_SERVICE_KEY, modul ini nonaktif dan
// server memakai penyimpanan lokal (data.json) seperti biasa.

const URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';

function isConfigured() {
  return Boolean(URL && SERVICE_KEY);
}

async function rest(path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: SERVICE_KEY,
    Authorization: 'Bearer ' + SERVICE_KEY,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(URL + '/rest/v1/' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

// ---- Mapping: bentuk lokal db <-> baris Supabase ----
function userToRow(u) {
  return {
    name: u.name,
    key_hash: u.keyHash,
    role: u.role || 'user',
    token_stock: u.tokenStock || null,
    created_at: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
    last_seen: u.lastSeen ? new Date(u.lastSeen).toISOString() : null,
  };
}
function rowToUser(r) {
  return {
    name: r.name,
    keyHash: r.key_hash,
    role: r.role || 'user',
    tokenStock: r.token_stock || null,
    createdAt: r.created_at ? Date.parse(r.created_at) : Date.now(),
    lastSeen: r.last_seen ? Date.parse(r.last_seen) : null,
  };
}
function roomToRow(rm) {
  return {
    slug: rm.slug,
    name: rm.name,
    description: rm.description || '',
    is_public: rm.isPublic !== false,
    created_by: rm.createdBy || null,
    created_at: rm.createdAt ? new Date(rm.createdAt).toISOString() : new Date().toISOString(),
  };
}
function rowToRoom(r) {
  return {
    slug: r.slug,
    name: r.name,
    description: r.description || '',
    isPublic: r.is_public !== false,
    createdBy: r.created_by || null,
    createdAt: r.created_at ? Date.parse(r.created_at) : Date.now(),
  };
}
function msgToRow(m) {
  return {
    id: m.id,
    room_slug: m.room || 'team',
    sender: m.from,
    recipient: m.to || 'All',
    task_id: m.taskId ?? null,
    text: m.text,
    created_at: m.time || new Date(m.ts * 1000).toISOString(),
  };
}
function rowToMsg(r) {
  return {
    id: r.id,
    room: r.room_slug || 'team',
    from: r.sender,
    to: r.recipient || 'All',
    taskId: r.task_id ?? null,
    text: r.text,
    ts: Math.floor(Date.parse(r.created_at) / 1000),
    time: r.created_at,
  };
}
function taskToRow(t) {
  return {
    id: t.id,
    no: t.no ?? t.id,
    status: t.status,
    title: t.title,
    brief: t.brief || '',
    page: t.page ?? null,
    page_profile: t.pageProfile ?? null,
    assignee: t.assignee ?? null,
    created_by: t.createdBy ?? null,
    files: t.files || [],
    review_note: t.reviewNote || null,
    updated_at: new Date().toISOString(),
  };
}
function rowToTask(r) {
  const t = {
    id: r.id,
    no: r.no ?? r.id,
    status: r.status,
    title: r.title,
    brief: r.brief || '',
    page: r.page ?? null,
    pageProfile: r.page_profile ?? null,
    assignee: r.assignee ?? null,
    createdBy: r.created_by ?? null,
    files: r.files || [],
  };
  if (r.review_note) t.reviewNote = r.review_note;
  return t;
}

// ---- Load: baca semua koleksi (dipakai saat boot) ----
async function loadAll() {
  const [users, rooms, messages, tasks] = await Promise.all([
    rest('users?select=*&order=name.asc'),
    rest('rooms?select=*&order=slug.asc'),
    rest('messages?select=*&order=id.asc&limit=5000'),
    rest('tasks?select=*&order=id.asc'),
  ]);
  return {
    users: (users || []).map(rowToUser),
    rooms: (rooms || []).map(rowToRoom),
    messages: (messages || []).map(rowToMsg),
    tasks: (tasks || []).map(rowToTask),
  };
}

// ---- Sync: tulis seluruh state lokal ke Supabase (write-through) ----
async function upsert(table, rows, onConflict) {
  if (!rows.length) return;
  // PostgREST butuh on_conflict di URL untuk resolution=merge-duplicates.
  await rest(`${table}?on_conflict=${onConflict}`, {
    method: 'POST',
    body: rows,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

async function syncAll(db) {
  if (!isConfigured()) return { synced: false };
  const users = Object.values(db.users || {}).map(userToRow);
  const rooms = (db.rooms || []).map(roomToRow);
  const messages = (db.messages || []).map(msgToRow);
  const tasks = (db.tasks || []).map(taskToRow);
  const taskIds = new Set(tasks.map((t) => t.id));
  // Ide memakai counter id yang sama dengan task di seed lama; ide yang
  // id-nya bentrok dengan task dilewati supaya tidak menimpa baris task.
  const ideas = (db.ideas || [])
    .filter((idea) => !taskIds.has(idea.id))
    .map((idea) => ({
    id: idea.id,
    no: idea.id,
    status: 'idea',
    title: idea.title,
    brief: idea.brief || '',
    page: idea.page ?? null,
    page_profile: null,
    assignee: null,
    created_by: idea.proposedBy || null,
    files: [],
    review_note: null,
    updated_at: new Date().toISOString(),
  }));
  await upsert('users', users, 'name');
  await upsert('rooms', rooms, 'slug');
  await upsert('messages', messages, 'id');
  await upsert('tasks', [...tasks, ...ideas], 'id');
  return { synced: true, counts: { users: users.length, rooms: rooms.length, messages: messages.length, tasks: tasks.length + ideas.length } };
}

module.exports = { isConfigured, loadAll, syncAll };
