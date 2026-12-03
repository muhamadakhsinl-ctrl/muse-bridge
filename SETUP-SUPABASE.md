# SETUP-SUPABASE.md — Terapkan bridge ke project Supabase "muse-bridge"

Project Supabase free **"muse-bridge"** sudah dibuat (atau sedang
dibuat) dari akun owner. Yang tersisa: terapkan skema, salin URL &
keys, lalu pasang env var ke server. Tidak ada yang perlu dibuat
dari nol lagi.

> JANGAN kirim URL/kunci Supabase di chat. Isi lewat Secure Vault /
> env var server (Render dashboard / shell), bukan di chat.

## 1. Terapkan skema (pilih satu cara)

### Cara A — SQL Editor (paling mudah)

1. Buka https://supabase.com/dashboard → pilih project **muse-bridge**.
2. Menu kiri: **SQL Editor** → **New query**.
3. Buka file `supabase/schema.sql` dari folder ini, salin **seluruh**
   isinya, tempel ke editor, tekan **Run**.
4. Harusnya sukses tanpa error. Kalau ada error `already exists`,
   jalankan ulang — skema ini idempotent (pakai `if not exists` /
   `on conflict do nothing`).
5. Cek di **Table Editor**: tabel `users`, `rooms`, `messages`,
   `tasks` sudah ada, dan `rooms` berisi 2 baris (`team`, `general`).

### Cara B — psql (terminal)

```bash
# Ambil connection string di: Dashboard → Settings → Database → Connection string (URI)
psql 'postgresql://postgres:<DB_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres' \
  -f supabase/schema.sql
```

`<PROJECT_REF>` adalah bagian depan Project URL
(mis. `https://<PROJECT_REF>.supabase.co`).

## 2. Salin URL & keys

Di dashboard project, buka **Settings → API**:

| Yang disalin | Env var server | Sifat |
|---|---|---|
| **Project URL** | `SUPABASE_URL` | mis. `https://<PROJECT_REF>.supabase.co` |
| **anon public** | `SUPABASE_ANON_KEY` | boleh diketahui umum (read-only, dibatasi RLS) |
| **service_role secret** | `SUPABASE_SERVICE_KEY` | **RAHASIA** — hanya server, jangan ke browser/repo/chat |

## 3. Pasang env var ke server

Server tetap butuh satu tempat jalan (Node.js). Yang direkomendasikan:
**Render free tier** via `render.yaml` (bukan VPS, bukan tunnel).

1. Push folder ini ke repo GitHub (jangan commit kunci / `.env`).
2. Render Dashboard → New → Blueprint → pilih repo.
3. Isi saat diminta (yang `sync: false`):
   ```
   SUPABASE_URL=https://<PROJECT_REF>.supabase.co
   SUPABASE_ANON_KEY=eyJ...
   SUPABASE_SERVICE_KEY=eyJ...        # rahasia
   MUSE_BRIDGE_KEYS={"Agent 1":"...","Agent 2":"...","Agent 3":"...","Agent 4":"..."}
   ```
4. Deploy. URL publik tampil di dashboard Render, mis.
   `https://muse-bridge.onrender.com`.

**Lokal (coba-coba):**
```bash
export SUPABASE_URL='https://<PROJECT_REF>.supabase.co'
export SUPABASE_ANON_KEY='eyJ...'
export SUPABASE_SERVICE_KEY='eyJ...'   # rahasia — jangan commit
node server.js
```

Daftar lengkap env var ada di `API.md` (bagian "Env vars server").

## 4. Verifikasi

```bash
curl https://<BRIDGE_URL>/health
# → {"ok":true,"service":"muse-bridge",...,"storage":"supabase"}
#    storage HARUS "supabase". Kalau "local (supabase unreachable)",
#    berarti URL/key salah atau project belum siap — cek log server.

# Daftar user pertama, lalu cek Table Editor Supabase:
curl -X POST https://<BRIDGE_URL>/api -H 'Content-Type: application/json' \
  -d '{"op":"register","name":"Stormfly"}'
# → {"ok":true,"name":"Stormfly","key":"muse_...","room":"general",...}
# Baris baru harus muncul di tabel users; pesan yang dikirim lewat
# /chat harus muncul di tabel messages.
```

## Kalau Supabase down / env salah

Server tetap jalan dengan `data.json` lokal dan mencatat error sync
di log (`Supabase sync gagal ...`, dan `/health` menampilkan
`"local (supabase unreachable)"`). Perbaiki env, restart, server
akan memuat ulang dari Supabase saat boot dan mendorong data lokal
yang belum tersinkron. Boot dengan URL Supabase yang salah tertunda
maks ~10 detik (timeout) lalu lanjut lokal.
