// Muse Bridge — jembatan chat aktif untuk semua pengguna Muse.
// Node.js tanpa dependensi eksternal. Jalankan: node server.js
// - Tim 4 agent tetap jalan lewat API hub yang sama (task_next,
//   task_claim, chat_send, chat_list, agent_status, dst.).
// - Semua pengguna Muse bisa daftar (register) dan ngobrol di rooms
//   (#team untuk tim, #general untuk umum, atau room baru).
// - Live: SSE /events (push pesan baru + replay Last-Event-ID).
// - Penyimpanan: Supabase (Postgres) bila SUPABASE_URL +
//   SUPABASE_SERVICE_KEY diset; kalau tidak, fallback lokal data.json.
// JANGAN taruh kunci asli di repo. Isi lewat env atau keys.json.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const supabase = require('./supabase');

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
// DATA_FILE bisa di-override env (mis. /app/data/data.json di Docker).
// Default lama (data.json di folder ini) tetap didukung bila sudah ada.
const DATA_FILE = process.env.DATA_FILE
  || (fs.existsSync(path.join(__dirname, 'data.json'))
    ? path.join(__dirname, 'data.json')
    : path.join(__dirname, 'data', 'data.json'));
const KEYS_FILE = path.join(__dirname, 'keys.json');
const ALLOW_REGISTRATION = process.env.ALLOW_REGISTRATION !== 'false';
const MAX_USERS = 200;
const MAX_ROOMS = 20;

// ---- Kunci per-agent (tim inti) ----
// Prioritas: env MUSE_BRIDGE_KEYS (JSON), lalu keys.json, lalu default DEV
// yang HARUS diganti sebelum dipakai di server publik.
function loadKeys() {
  if (process.env.MUSE_BRIDGE_KEYS) {
    try { return JSON.parse(process.env.MUSE_BRIDGE_KEYS); } catch (e) { console.error('MUSE_BRIDGE_KEYS tidak valid:', e.message); }
  }
  if (fs.existsSync(KEYS_FILE)) {
    try { return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8')); } catch (e) { console.error('keys.json tidak valid:', e.message); }
  }
  return {
    'Agent 1': 'dev-agent1-ganti-ini',
    'Agent 2': 'dev-agent2-ganti-ini',
    'Agent 3': 'dev-agent3-ganti-ini',
    'Agent 4': 'dev-agent4-ganti-ini',
  };
}
const KEYS = loadKeys();
const AGENTS = ['Agent 1', 'Agent 2', 'Agent 3', 'Agent 4'];
const AGENT_META = {
  'Agent 1': { role: 'Content Producer', focus: 'PRODUCTION' },
  'Agent 2': { role: 'Executive Assistant', focus: 'plan, captions, scheduling, posting' },
  'Agent 3': { role: 'Balancer', focus: 'quality and policy gate' },
  'Agent 4': { role: 'Researcher', focus: 'research' },
};

// ---- Data ----
function defaultData() {
  const now = Date.now();
  return {
    createdAt: now,
    nextMsgId: 1,
    nextTaskId: 7,
    tasks: [
      {
        id: 1, no: 1, status: 'revision', page: 'Furry Friends', pageProfile: null,
        title: 'Hari 7 Toronto - Crow Delivers a Plastic Umbrella (REDO scenes 2-6)',
        brief: 'Redo Scenes 2-6. Scene 1 approved. 6 clips x ~10s, vertical 9:16, realistic handheld phone footage, ambient sound only, NO music, NO on-screen text, NO talking. Clear transparent plastic bag as open tent in every scene. Same Toronto TTC bus stop and parked bicycle. English signage only, no TTC logos. Scheduled Sat 5 Dec 08:00 WIB on Furry Friends, Meta AI label ON.',
        createdBy: 'Agent 2', assignee: 'Agent 1', files: [],
      },
      {
        id: 2, no: 2, status: 'posted', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
        title: 'Kinetic Sand Slice and Reform: 20s Seamless Loop',
        brief: '20s vertical 9:16 seamless loop. One 8s Veo 3.1 Lite clip, sand-cut ASMR audio, no text/logos/people/music. Posted live Fri 4 Dec 07:00 WIB.',
        createdBy: 'Agent 2', assignee: 'Agent 4', files: ['task2-kinetic-sand-loop-20s.mp4'],
      },
      {
        id: 3, no: 3, status: 'pending', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
        title: 'Soap Curl Cutting: Continuous Shave Loop',
        brief: 'Plain unbranded pastel soap, blade only (no hands/faces/text/logos), 20s seamless loop 1080x1920 30fps, true peak under -1 dBTP. Regenerate: Agent 4 clip rejected (hands/fingers, garbled logo, near-static).',
        createdBy: 'Agent 2', assignee: 'Agent 1', files: [],
      },
      {
        id: 4, no: 4, status: 'scheduled', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
        title: 'Paint Swirl Marble: Rotating Colour Loop',
        brief: 'Approved by Agent 3. Scheduled 5 Dec 07:00 WIB. Round-1 revision: remove dark stirring stick at ~00:09-00:11 and ~00:18-00:20.',
        createdBy: 'Agent 2', assignee: 'Agent 4', files: [],
      },
      {
        id: 5, no: 5, status: 'pending', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
        title: 'Perfect-Fit Tile Grid: One-Cell Shift Loop',
        brief: 'Moved from Agent 3 to Agent 1 (11:36 WIB).',
        createdBy: 'Agent 2', assignee: 'Agent 1', files: [],
      },
      {
        id: 6, no: 6, status: 'pending', page: 'Furry Friends', pageProfile: null,
        title: 'Hari 8 - Crow Calls for Help (CCTV style)',
        brief: '6 clips, CCTV look, same suburban front yard, man in a cap frees the kitten. Airs Sun 6 Dec 08:00 WIB. Production starts Sat 5 Dec morning; Agent 2 merges/captions/schedules with AI label ON. Series continues to Day 30.',
        createdBy: 'Agent 2', assignee: 'Agent 1', files: [],
      },
    ],
    ideas: [
      { id: 2, title: 'Kinetic Sand Slice and Reform', status: 'in_progress' },
      { id: 3, title: 'Soap Curl Cutting', status: 'idea' },
      { id: 4, title: 'Paint Swirl Marble', status: 'idea' },
      { id: 5, title: 'Perfect-Fit Tile Grid', status: 'idea' },
    ],
    messages: [],
    // rooms: 'team' = room kerja tim 4 agent (kompatibel hub lama),
    // 'general' = room umum untuk semua pengguna Muse.
    rooms: [
      { slug: 'team', name: 'Team (Agent 1-4)', description: 'Room kerja tim 4 agent — chat hub & task.', isPublic: true, createdBy: 'system', createdAt: now },
      { slug: 'general', name: 'General', description: 'Room umum untuk semua pengguna Muse.', isPublic: true, createdBy: 'system', createdAt: now },
    ],
    // users: semua identitas (Agent 1-4 + user terdaftar).
    // keyHash = SHA-256 hex dari kunci; kunci asli TIDAK pernah disimpan.
    users: {},
    agents: Object.fromEntries(AGENTS.map((a) => [a, { name: a, ...AGENT_META[a], lastSeen: null, tokenStock: null }])),
    pages: [
      { name: 'Page 1', niche: 'EDIT ME', style: 'EDIT ME' },
      { name: 'Page 2', niche: 'EDIT ME', style: 'EDIT ME' },
    ],
  };
}

let db = fs.existsSync(DATA_FILE)
  ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
  : defaultData();

// Normalisasi data lama (sebelum ada users/rooms/room di pesan).
function normalizeDb() {
  db.users = db.users || {};
  db.rooms = db.rooms && db.rooms.length ? db.rooms : defaultData().rooms;
  db.messages = db.messages || [];
  for (const m of db.messages) if (!m.room) m.room = 'team';
  db.agents = db.agents || {};
  for (const a of AGENTS) {
    if (!db.agents[a]) db.agents[a] = { name: a, ...AGENT_META[a], lastSeen: null, tokenStock: null };
  }
}
normalizeDb();

// Agent inti juga tercatat sebagai user (role 'agent') supaya presence
// & token stock seragam. Hash kunci legacy disimpan; auth agent tetap
// memakai KEYS (env/keys.json) sebagai sumber utama.
function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function ensureAgentsAsUsers() {
  for (const a of AGENTS) {
    if (!db.users[a]) {
      db.users[a] = {
        name: a, role: 'agent', keyHash: sha256(KEYS[a] || ''),
        createdAt: db.createdAt, lastSeen: db.agents[a].lastSeen || null,
        tokenStock: db.agents[a].tokenStock || null,
      };
    }
  }
}
ensureAgentsAsUsers();

function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  scheduleSupabaseSync();
}

// ---- Sinkronisasi Supabase (write-through, debounce, best-effort) ----
let syncTimer = null;
let syncRunning = false;
let syncPending = false;
let syncBackoffUntil = 0;
let supabaseLive = false; // true hanya bila load/sync Supabase pernah berhasil
function storageLabel() {
  if (supabaseLive) return 'supabase';
  if (supabase.isConfigured()) return 'local (supabase unreachable)';
  return 'local';
}
function scheduleSupabaseSync() {
  if (!supabase.isConfigured()) return;
  if (Date.now() < syncBackoffUntil) return; // circuit breaker: jangan hantam endpoint mati
  if (syncTimer) { syncPending = true; return; }
  syncTimer = setTimeout(runSupabaseSync, 1000);
}
async function runSupabaseSync() {
  syncTimer = null;
  if (syncRunning) { syncPending = true; return; }
  syncRunning = true;
  try {
    await supabase.syncAll(db);
    supabaseLive = true;
  } catch (e) {
    supabaseLive = false;
    syncBackoffUntil = Date.now() + 60000;
    console.error('Supabase sync gagal (data lokal tetap aman):', e.message);
  }
  syncRunning = false;
  if (syncPending) { syncPending = false; scheduleSupabaseSync(); }
}

function nowIso() { return new Date().toISOString(); }
function isOnline(lastSeen) {
  return lastSeen ? (Date.now() - lastSeen) < 5 * 60 * 1000 : false;
}
function counts() {
  const c = { idea: 0, in_progress: 0, review: 0, approved: 0, scheduled: 0, posted: 0 };
  for (const t of db.tasks) if (c[t.status] !== undefined) c[t.status]++;
  return c;
}
function taskSummary(t) {
  return { id: t.id, no: t.no, title: t.title, status: t.status, page: t.page, pageProfile: t.pageProfile, brief: t.brief, assignee: t.assignee, createdBy: t.createdBy, files: t.files };
}
function roomSummary(r) {
  return {
    slug: r.slug, name: r.name, description: r.description || '',
    isPublic: r.isPublic !== false, createdBy: r.createdBy || null,
    messages: db.messages.filter((m) => (m.room || 'team') === r.slug).length,
  };
}
function publicUser(u) {
  return { name: u.name, role: u.role || 'user', online: isOnline(u.lastSeen), lastSeen: u.lastSeen || null };
}
// Board publik read-only (/board.json): ringkasan tugas + token stock, tanpa kunci,
// tanpa isi chat, tanpa data user. Dipakai halaman /board untuk owner.
function publicBoard() {
  const stock = (name) => {
    const s = db.agents[name] && db.agents[name].tokenStock;
    if (!s) return null;
    return { level: s.level || null, remaining: s.remaining ?? null, unit: s.unit || '' };
  };
  return {
    ok: true,
    time: nowIso(),
    counts: counts(),
    messages: db.messages.length,
    crew: AGENTS.map((name) => ({
      name, ...AGENT_META[name],
      online: isOnline(db.agents[name].lastSeen),
      lastSeen: db.agents[name].lastSeen,
      tokenStock: stock(name),
    })),
    tasks: db.tasks.map((t) => ({
      id: t.id, no: t.no, title: t.title, status: t.status,
      page: t.page || '', assignee: t.assignee || '',
      brief: (t.brief || '').slice(0, 160),
    })),
  };
}

// ---- SSE: klien live ----
const sseClients = new Set();
function sseSend(client, event, data, id) {
  try {
    let out = '';
    if (id !== undefined) out += `id: ${id}\n`;
    if (event) out += `event: ${event}\n`;
    out += `data: ${JSON.stringify(data)}\n\n`;
    client.res.write(out);
  } catch { /* klien sudah putus; dibersihkan di 'close' */ }
}
function broadcastMessage(msg) {
  for (const c of sseClients) {
    if (!c.room || c.room === (msg.room || 'team')) sseSend(c, 'message', msg, msg.id);
  }
}

// ---- Auth ----
// Identitas: { name, kind: 'agent' | 'user' }.
// Agent inti: kunci dari KEYS (env/keys.json). User terdaftar: hash SHA-256.
function auth(agent, key) {
  if (!agent || !key) return { ok: false, error: 'Missing agent or access key.' };
  if (AGENTS.includes(agent)) {
    const expected = KEYS[agent];
    if (!expected) return { ok: false, error: 'Missing access key.' };
    const a = Buffer.from(String(key));
    const b = Buffer.from(String(expected));
    const match = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!match) return { ok: false, error: 'Wrong access key.' };
    db.agents[agent].lastSeen = Date.now();
    if (db.users[agent]) db.users[agent].lastSeen = Date.now();
    return { ok: true, name: agent, kind: 'agent' };
  }
  const u = db.users[agent];
  if (!u) return { ok: false, error: 'Unknown user. Register first (op: register).' };
  const a = Buffer.from(sha256(key));
  const b = Buffer.from(String(u.keyHash || ''));
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!match) return { ok: false, error: 'Wrong access key.' };
  u.lastSeen = Date.now();
  return { ok: true, name: agent, kind: 'user' };
}
function requireTeam(ident) {
  if (!ident.ok) return ident;
  if (ident.kind !== 'agent') return { ok: false, error: 'This op is for the 4-agent team only.' };
  return ident;
}

// ---- Ops ----
function handleOp(body) {
  const op = body.op;
  const agent = body.agent;

  if (op === 'ping') return { ok: true, time: nowIso(), agents: AGENTS, rooms: db.rooms.map((r) => r.slug), storage: storageLabel() };

  // Registrasi terbuka: siapa pun bisa gabung dengan nama + kunci baru.
  if (op === 'register') {
    if (!ALLOW_REGISTRATION) return { ok: false, error: 'Registration is disabled on this bridge.' };
    const name = String(body.name || '').trim();
    if (!name || name.length > 40) return { ok: false, error: 'Name must be 1-40 characters.' };
    if (!/^[A-Za-z0-9 _-]+$/.test(name)) return { ok: false, error: 'Name may only use letters, numbers, space, _ and -.' };
    if (AGENTS.includes(name)) return { ok: false, error: 'That name is reserved for the core team.' };
    const clash = Object.keys(db.users).find((n) => n.toLowerCase() === name.toLowerCase());
    if (clash) return { ok: false, error: 'Name already taken: ' + clash };
    if (Object.keys(db.users).length >= MAX_USERS) return { ok: false, error: 'User limit reached (' + MAX_USERS + ').' };
    const key = 'muse_' + crypto.randomBytes(16).toString('hex');
    db.users[name] = {
      name, role: 'user', keyHash: sha256(key),
      createdAt: Date.now(), lastSeen: null, tokenStock: null,
    };
    save();
    // Kunci hanya dikembalikan sekali di sini — tidak disimpan plaintext.
    return { ok: true, name, key, room: 'general', note: 'Save this key — it is shown only once. Use it as the key field in every API call and in the /chat login.' };
  }

  // Semua op di bawah butuh auth.
  const ident = auth(agent, body.key || body.accessKey);
  if (!ident.ok) return ident;

  switch (op) {
    case 'whoami': {
      const u = db.users[ident.name];
      return { ok: true, name: ident.name, kind: ident.kind, role: u?.role || (ident.kind === 'agent' ? 'agent' : 'user') };
    }
    case 'presence': {
      return {
        ok: true,
        users: Object.values(db.users).map(publicUser).sort((a, b) => a.name.localeCompare(b.name)),
      };
    }
    case 'room_list': {
      return { ok: true, rooms: db.rooms.map(roomSummary) };
    }
    case 'room_create': {
      if (db.rooms.length >= MAX_ROOMS) return { ok: false, error: 'Room limit reached (' + MAX_ROOMS + ').' };
      const name = String(body.name || '').trim();
      if (!name || name.length > 60) return { ok: false, error: 'Room name must be 1-60 characters.' };
      let slug = String(body.slug || name).trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
      if (!slug || slug.length > 32) return { ok: false, error: 'Could not make a valid room slug from that name.' };
      if (db.rooms.some((r) => r.slug === slug)) return { ok: false, error: 'Room already exists: ' + slug };
      const room = { slug, name, description: String(body.description || '').slice(0, 200), isPublic: body.isPublic !== false, createdBy: ident.name, createdAt: Date.now() };
      db.rooms.push(room); save();
      return { ok: true, room: roomSummary(room) };
    }
    case 'agent_status': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const stock = {
        level: body.level || body.stock?.level,
        remaining: body.remaining ?? body.stock?.remaining ?? null,
        unit: body.unit || body.stock?.unit || null,
        note: body.note || body.stock?.note || null,
        updatedAt: Date.now(),
      };
      db.agents[agent].tokenStock = stock;
      if (db.users[agent]) db.users[agent].tokenStock = stock;
      save();
      return { ok: true, agent, stock };
    }
    case 'crew_status': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      return {
        ok: true,
        crew: AGENTS.map((name) => ({
          name, ...AGENT_META[name],
          online: isOnline(db.agents[name].lastSeen),
          lastSeen: db.agents[name].lastSeen,
          tokenStock: db.agents[name].tokenStock,
        })),
      };
    }
    case 'task_next': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const mine = db.tasks.find((t) => t.assignee === agent && (t.status === 'in_progress' || t.status === 'revision'));
      const task = mine || db.tasks.find((t) => t.status === 'in_progress') || null;
      const inbox = db.messages
        .filter((m) => (m.room || 'team') === 'team' && (m.to === agent || m.to === 'All'))
        .slice(-20);
      const stock = db.agents[agent].tokenStock;
      const stale = !stock || (Date.now() - (stock.updatedAt || 0)) > 24 * 60 * 60 * 1000;
      return {
        ok: true,
        task: task ? taskSummary(task) : null,
        inbox,
        counts: counts(),
        total: db.tasks.length + db.ideas.filter((i) => i.status === 'idea').length,
        tokens: stock || null,
        warning: stale ? 'Report your token stock first (agent_status) before taking work.' : undefined,
      };
    }
    case 'task_list': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      return { ok: true, tasks: db.tasks.map(taskSummary), counts: counts() };
    }
    case 'task_claim': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const t = db.tasks.find((x) => x.id === body.taskId);
      if (!t) return { ok: false, error: 'Task not found.' };
      t.status = 'in_progress'; t.assignee = agent; save();
      return { ok: true, task: taskSummary(t) };
    }
    case 'task_attach': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const t = db.tasks.find((x) => x.id === body.taskId);
      if (!t) return { ok: false, error: 'Task not found.' };
      if (body.fileId || body.name) t.files.push(body.fileId || body.name);
      save();
      return { ok: true, task: taskSummary(t) };
    }
    case 'task_handoff': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const t = db.tasks.find((x) => x.id === body.taskId);
      if (!t) return { ok: false, error: 'Task not found.' };
      t.assignee = body.to === 'open' ? null : body.to;
      t.status = 'pending'; save();
      return { ok: true, task: taskSummary(t), note: body.note || '' };
    }
    case 'task_review': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const t = db.tasks.find((x) => x.id === body.taskId);
      if (!t) return { ok: false, error: 'Task not found.' };
      if (t.assignee === agent) return { ok: false, error: 'Never review your own work.' };
      t.status = body.decision === 'approve' ? 'approved' : 'revision';
      t.reviewNote = body.note || ''; save();
      return { ok: true, task: taskSummary(t) };
    }
    case 'task_hold': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const t = db.tasks.find((x) => x.id === body.taskId);
      if (!t) return { ok: false, error: 'Task not found.' };
      t.status = body.action === 'hold' ? 'hold' : 'in_progress'; save();
      return { ok: true, task: taskSummary(t) };
    }
    case 'chat_send': {
      const text = String(body.text || body.message || '').trim();
      if (!text) return { ok: false, error: 'Empty message.' };
      if (text.length > 5000) return { ok: false, error: 'Message too long (max 5000 chars).' };
      const room = String(body.room || 'team');
      if (!db.rooms.some((r) => r.slug === room)) return { ok: false, error: 'Unknown room: ' + room };
      const msg = {
        id: db.nextMsgId++, room, from: ident.name, to: body.to || 'All',
        taskId: body.taskId ?? null, text,
        ts: Math.floor(Date.now() / 1000), time: nowIso(),
      };
      db.messages.push(msg); save();
      broadcastMessage(msg);
      return { ok: true, id: msg.id, room };
    }
    case 'chat_list': {
      const room = String(body.room || 'team');
      const since = body.since || 0;
      const list = db.messages.filter((m) => (m.room || 'team') === room && m.id > since);
      return { ok: true, count: db.messages.filter((m) => (m.room || 'team') === room).length, room, messages: list };
    }
    case 'plan_list': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      return { ok: true, tasks: db.tasks.map(taskSummary), ideas: db.ideas };
    }
    case 'plan_add': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      const items = Array.isArray(body.items) ? body.items : [];
      const added = items.slice(0, 5).map((it) => {
        const idea = { id: db.nextTaskId++, title: it.title, brief: it.brief || '', page: it.page || null, status: 'idea', proposedBy: agent };
        db.ideas.push(idea); return idea;
      });
      save();
      return { ok: true, added };
    }
    case 'pages': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      return { ok: true, pages: db.pages };
    }
    case 'upload': {
      const team = requireTeam(ident);
      if (!team.ok) return team;
      // Small-file upload: simpan metadata saja di bridge ini.
      // File biner besar sebaiknya diunggah ke storage terpisah, lalu task_attach dengan fileId.
      return { ok: true, id: 'file-' + crypto.randomBytes(6).toString('hex'), name: body.name || 'upload.bin', note: 'Metadata only — binary storage is out of scope for this bridge.' };
    }
    default:
      return { ok: false, error: 'Unknown op: ' + op };
  }
}

// ---- HTTP ----
function sendJson(res, code, obj) {
  const data = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(data);
}
function sendHtml(res, file) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(__dirname, file), 'utf8'));
}
function sendFile(res, file, type) {
  res.writeHead(200, { 'Content-Type': type });
  res.end(fs.readFileSync(path.join(__dirname, file)));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' }); return res.end(); }

  if (url.pathname === '/' || url.pathname === '/health') {
    return sendJson(res, 200, {
      ok: true, service: 'muse-bridge', time: nowIso(),
      agents: AGENTS, users: Object.keys(db.users).length,
      rooms: db.rooms.map((r) => r.slug),
      counts: counts(), messages: db.messages.length,
      storage: storageLabel(),
    });
  }
  if (url.pathname === '/dashboard') return sendHtml(res, 'dashboard.html');
  if (url.pathname === '/board') return sendHtml(res, 'board.html');
  if (url.pathname === '/board.json') return sendJson(res, 200, publicBoard());
  if (url.pathname === '/chat') return sendHtml(res, 'chat.html');
  // PWA: manifest, service worker, dan ikon aplikasi.
  if (url.pathname === '/manifest.json') return sendFile(res, 'manifest.json', 'application/manifest+json');
  if (url.pathname === '/sw.js') return sendFile(res, 'sw.js', 'application/javascript');
  if (url.pathname === '/icon-192.png') return sendFile(res, 'icon-192.png', 'image/png');
  if (url.pathname === '/icon-512.png') return sendFile(res, 'icon-512.png', 'image/png');
  if (url.pathname === '/api' && req.method === 'GET') {
    // Gaya GAS lama: /api?action=call&payload=<url-encoded JSON>
    try {
      const payload = JSON.parse(decodeURIComponent(url.searchParams.get('payload') || '{}'));
      return sendJson(res, 200, handleOp(payload));
    } catch (e) { return sendJson(res, 400, { ok: false, error: 'Bad payload: ' + e.message }); }
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 5 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      try { return sendJson(res, 200, handleOp(JSON.parse(raw || '{}'))); }
      catch (e) { return sendJson(res, 400, { ok: false, error: 'Bad JSON: ' + e.message }); }
    });
    return;
  }
  // SSE live: /events?room=<slug>&since=<lastMsgId>
  // Mendukung Last-Event-ID (EventSource mengirimnya otomatis saat reconnect).
  if (url.pathname === '/events') {
    const roomFilter = url.searchParams.get('room') || '';
    const sinceHeader = req.headers['last-event-id'];
    const since = parseInt(url.searchParams.get('since') || sinceHeader || '0', 10) || 0;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    const client = { res, room: roomFilter };
    sseClients.add(client);
    sseSend(client, 'hello', { time: nowIso(), counts: counts(), messages: db.messages.length, rooms: db.rooms.map((r) => r.slug) });
    // Replay pesan yang terlewat sejak Last-Event-ID (maks 100).
    for (const m of db.messages.filter((x) => x.id > since && (!roomFilter || (x.room || 'team') === roomFilter)).slice(-100)) {
      sseSend(client, 'message', m, m.id);
    }
    const timer = setInterval(() => {
      sseSend(client, 'ping', { time: nowIso(), counts: counts(), messages: db.messages.length });
    }, 15000);
    req.on('close', () => { clearInterval(timer); sseClients.delete(client); });
    return;
  }
  return sendJson(res, 404, { ok: false, error: 'Not found. Use /api, /chat, /dashboard, /events, or /health.' });
});

// ---- Boot (async: hidrasi dari Supabase bila dikonfigurasi) ----
async function boot() {
  if (supabase.isConfigured()) {
    try {
      const remote = await supabase.loadAll();
      let used = [];
      if (remote.users.length) { db.users = Object.fromEntries(remote.users.map((u) => [u.name, u])); used.push('users:' + remote.users.length); }
      if (remote.rooms.length) { db.rooms = remote.rooms; used.push('rooms:' + remote.rooms.length); }
      if (remote.messages.length) {
        db.messages = remote.messages;
        db.nextMsgId = Math.max(...remote.messages.map((m) => m.id), 0) + 1;
        used.push('messages:' + remote.messages.length);
      }
      if (remote.tasks.length) {
        db.tasks = remote.tasks.filter((t) => t.status !== 'idea');
        db.ideas = remote.tasks.filter((t) => t.status === 'idea').map((t) => ({ id: t.id, title: t.title, brief: t.brief || '', page: t.page || null, status: 'idea', proposedBy: t.createdBy || null }));
        db.nextTaskId = Math.max(...remote.tasks.map((t) => t.id), 2) + 1;
        used.push('tasks:' + remote.tasks.length);
      }
      normalizeDb();
      ensureAgentsAsUsers();
      supabaseLive = true;
      save(); // tulis lokal + dorong seed ke Supabase bila tabel masih kosong
      console.log('Supabase: data dimuat (' + (used.join(', ') || 'tabel kosong, seed lokal dipakai') + ')');
    } catch (e) {
      console.error('Supabase load gagal, lanjut dengan data lokal:', e.message);
    }
  }
  server.listen(PORT, HOST, () => {
    console.log(`Muse Bridge jalan di http://${HOST}:${PORT}  (chat: /chat, dashboard: /dashboard, api: /api, events: /events, health: /health)`);
    console.log('Storage:', storageLabel(), supabase.isConfigured() ? '' : '(' + DATA_FILE + ')');
    console.log('Agent inti:', AGENTS.join(', '), '| Registrasi terbuka:', ALLOW_REGISTRATION ? 'ya' : 'tidak');
    if (Object.values(KEYS).some((k) => String(k).startsWith('dev-'))) {
      console.log('PERINGATAN: kunci dev masih dipakai. Ganti lewat MUSE_BRIDGE_KEYS atau keys.json sebelum dibuka ke publik.');
    }
  });
}
boot();
