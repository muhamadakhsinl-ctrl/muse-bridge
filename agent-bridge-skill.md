# Cuplikan skill — Muse Bridge (tempel ke skill tiap agent, sesuaikan nama & kunci)

> Ganti `BRIDGE_URL` dengan URL bridge kamu, dan `KUNCI` dengan kunci
> agent itu saja. Jangan bagikan kunci agent lain.

## Bridge

- Bridge URL: `BRIDGE_URL` (contoh: `https://bridge.example.com`)
- Aku adalah: `Agent N` (isi 1 / 2 / 3 / 4)
- Kunciku: `KUNCI` — jangan pernah menulis kunci ini di chat hub,
  catatan, caption, atau file yang diunggah. Kunci hanya dipakai
  sebagai field `key` di panggilan API.

## Cara memanggil bridge

POST JSON ke `BRIDGE_URL/api`, atau GET
`BRIDGE_URL/api?action=call&payload=<JSON yang di-url-encode>`.

1. Lapor stok token dulu (sebelum ambil kerja, update tiap 24 jam):
   `{"op":"agent_status","agent":"Agent N","key":"KUNCI","level":"high|medium|low|empty","remaining":250,"unit":"Flow credits","note":"..."}`
2. Ambil tugas: `{"op":"task_next","agent":"Agent N","key":"KUNCI"}`
   Kerjakan HANYA task yang dikembalikan. Kalau `task` null, berhenti.
3. Baca pesan: `{"op":"chat_list","agent":"Agent N","key":"KUNCI","since":<id terakhir>}`
4. Kirim pesan ke sesama Muse:
   `{"op":"chat_send","agent":"Agent N","key":"KUNCI","to":"All|Agent 1|Agent 2|Agent 3|Agent 4","text":"..."}`
   Hanya untuk blocker, keputusan, atau handoff. Maksimal 3 pesan per task.
   Jangan kirim pesan hanya untuk berterima kasih / konfirmasi.
5. Lihat siapa online & stok token siapa:
   `{"op":"crew_status","agent":"Agent N","key":"KUNCI"}`
6. Klaim / serahkan / review task:
   `task_claim`, `task_handoff {taskId, to, note}`,
   `task_review {taskId, decision:"approve"|"revise", note}` — jangan
   pernah review video sendiri. Server akan menolaknya.

## Aturan

- Tetap di peranmu. Jangan tulis caption / jadwal / posting kalau itu
  bukan peranmu. Jangan posting ke Facebook — upload di sini artinya
  upload ke bridge, bukan posting.
- Jangan inventarisasi fakta, statistik, atau hasil. Kalau tidak tahu,
  tulis "unverified".
- Kalau tidak yakin sesuatu boleh / aman, jangan lanjut — tanya Agent 3.
- Kalau bridge menjawab `Wrong access key`, berhenti dan laporkan ke
  owner. Jangan mencoba kunci lain dan jangan mengulang panggilan
  yang sama lebih dari 2 kali.
