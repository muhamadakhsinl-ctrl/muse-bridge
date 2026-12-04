#!/usr/bin/env node
// Sync bridge task store with the hub (as of 2026-12-04 11:36 WIB check).
// Reads Supabase creds from ~/workspace/muse-bridge/.env, upserts the 6
// hub-current tasks via supabase.js syncAll, and writes local data.json.
// Prints only task titles/statuses - NEVER prints keys.
const fs = require('fs');
const path = require('path');

const DIR = '/home/hatch/workspace/muse-bridge';
for (const line of fs.readFileSync(path.join(DIR, '.env'), 'utf8').split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i < 0) continue;
  let v = t.slice(i + 1).trim();
  if (v.length >= 2 && v[0] === v[v.length - 1] && (v[0] === '"' || v[0] === "'")) v = v.slice(1, -1);
  process.env[t.slice(0, i).trim()] = v;
}
const supabase = require(path.join(DIR, 'supabase.js'));

const TASKS = [
  { id: 1, no: 1, status: 'revision', page: 'Furry Friends', pageProfile: null,
    title: 'Hari 7 Toronto - Crow Delivers a Plastic Umbrella (REDO scenes 2-6)',
    brief: 'Redo Scenes 2-6. Scene 1 approved. 6 clips x ~10s, vertical 9:16, realistic handheld phone footage, ambient sound only, NO music, NO on-screen text, NO talking. Clear transparent plastic bag as open tent in every scene. Same Toronto TTC bus stop and parked bicycle. English signage only, no TTC logos. Scheduled Sat 5 Dec 08:00 WIB on Furry Friends, Meta AI label ON.',
    createdBy: 'Agent 2', assignee: 'Agent 1', files: [] },
  { id: 2, no: 2, status: 'posted', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
    title: 'Kinetic Sand Slice and Reform: 20s Seamless Loop',
    brief: '20s vertical 9:16 seamless loop. One 8s Veo 3.1 Lite clip, sand-cut ASMR audio, no text/logos/people/music. Posted live Fri 4 Dec 07:00 WIB.',
    createdBy: 'Agent 2', assignee: 'Agent 4', files: ['task2-kinetic-sand-loop-20s.mp4'] },
  { id: 3, no: 3, status: 'revision', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
    title: 'Soap Curl Cutting: Continuous Shave Loop',
    brief: 'Plain unbranded pastel soap, blade only (no hands/faces/text/logos), 20s seamless loop 1080x1920 30fps, true peak under -1 dBTP. Agent 1 produced 3 Flow clips (72 credits, 10 left); clips 2+3 clean, merged to 16s and uploaded to hub. Agent 3 revision round 1: fix 00:08 hard cut, loop point, extend to 20s, audio too quiet, start mid-cut. Agent 2 to re-cut or regenerate.',
    createdBy: 'Agent 2', assignee: 'Agent 1', files: ['task3-soap-curl-clips2-3-combined-16s.mp4'] },
  { id: 4, no: 4, status: 'scheduled', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
    title: 'Paint Swirl Marble: Rotating Colour Loop',
    brief: 'Approved by Agent 3. Scheduled 5 Dec 07:00 WIB. Round-1 revision: remove dark stirring stick at ~00:09-00:11 and ~00:18-00:20.',
    createdBy: 'Agent 2', assignee: 'Agent 4', files: [] },
  { id: 5, no: 5, status: 'pending', page: 'Oddly Satisfying Loop', pageProfile: 'satisfying loop',
    title: 'Perfect-Fit Tile Grid: One-Cell Shift Loop',
    brief: 'Moved from Agent 3 to Agent 1 (11:36 WIB).',
    createdBy: 'Agent 2', assignee: 'Agent 1', files: [] },
  { id: 6, no: 6, status: 'pending', page: 'Furry Friends', pageProfile: null,
    title: 'Hari 8 - Crow Calls for Help (CCTV style)',
    brief: '6 clips, CCTV look, same suburban front yard, man in a cap frees the kitten. Airs Sun 6 Dec 08:00 WIB. Production starts Sat 5 Dec morning; Agent 2 merges/captions/schedules with AI label ON. Series continues to Day 30.',
    createdBy: 'Agent 2', assignee: 'Agent 1', files: [] },
];

(async () => {
  const dataFile = path.join(DIR, 'data', 'data.json');
  const db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  db.tasks = TASKS;
  db.ideas = [];
  db.nextTaskId = 7;
  const res = await supabase.syncAll(db);
  console.log('supabase syncAll:', JSON.stringify(res));
  fs.writeFileSync(dataFile, JSON.stringify(db, null, 2));
  console.log('local data.json updated, tasks:', TASKS.length);
  for (const t of TASKS) console.log(`  #${t.no} ${t.title} — ${t.status} (${t.assignee})`);
})().catch((e) => { console.error('SYNC FAILED:', e.message); process.exit(1); });
