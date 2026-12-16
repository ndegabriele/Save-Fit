/**
 * Check the test posts' workouts by hand, so model-test can score every model (Sonnet included)
 * against answers a person checked instead of against Sonnet's own.
 *
 *   npm run gold                 # then open http://localhost:5055
 *   npm run gold -- --limit 30   # more posts (model-test then needs --limit 30 too)
 *
 * Shows the same posts model-test uses: the video, the post's text and the current workout (Sonnet's,
 * or your earlier answer), with the other models' answers from earlier model-test runs marked where
 * they differ. Save writes your answer as a fix (data/dataset/corrections/gold-<id>.json, the same
 * format the app sends) and your "also OK" names to data/dataset/gold-aliases.json. Only on this Mac:
 * the page listens on localhost only.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { cleanSourceUrl, CorrectionBody, correctionsDir, loadExamples, type Correction } from '../src/dataset.ts';
import type { WorkoutPlan } from '../src/schema.ts';
import { aliasesFile, creatorOf, loadAliases, pickTestPosts, type TestPost } from './test-posts.ts';

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: process.env.DATA_DIR || './data' },
    limit: { type: 'string', default: '15' },
    port: { type: 'string', default: '5055' },
  },
});
const dataDir = path.resolve(values.data!);
const port = Number(values.port) || 5055;

// The posts are fixed when the page starts, so checking one never swaps another out of the list.
const posts: TestPost[] = (await pickTestPosts(dataDir, Number(values.limit) || 15)).picked;
/** Re-reads the posts' workouts, with the answers just saved. */
async function refresh() {
  const latest = new Map((await loadExamples(dataDir, { corrections: true })).map((e) => [e.id, e]));
  for (const p of posts) p.ex = latest.get(p.ex.id) ?? p.ex;
}
if (!posts.length) {
  console.error(`No downloaded imports with a saved example in ${dataDir}. Run this in server/ on the Mac that ran the bulk imports.`);
  process.exit(1);
}

/** The newest answer of each earlier model-test setting, by example id. */
async function otherAnswers(): Promise<Map<string, Map<string, WorkoutPlan>>> {
  const dir = path.join(dataDir, 'eval');
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^model-test-.*\.json$/.test(f)).sort();
  const out = new Map<string, Map<string, WorkoutPlan>>();
  for (const f of files) {
    try {
      const run = JSON.parse(await readFile(path.join(dir, f), 'utf8')) as { rows?: { id: string; results?: Record<string, { plan?: WorkoutPlan }> }[] };
      for (const row of run.rows ?? []) {
        const m = out.get(row.id) ?? new Map<string, WorkoutPlan>();
        for (const [name, r] of Object.entries(row.results ?? {})) if (r?.plan?.blocks) m.set(name === 'today' ? 'sonnet' : name, r.plan);
        out.set(row.id, m);
      }
    } catch {
      // A run that stopped half way may not be valid JSON.
    }
  }
  return out;
}

async function listPosts() {
  const others = await otherAnswers();
  const aliases = await loadAliases(dataDir);
  return posts.map(({ ex, job, video, frames }) => ({
    id: ex.id,
    job,
    hasVideo: Boolean(video),
    stills: frames.map((f) => f.t),
    url: ex.sourceUrl,
    coach: creatorOf(ex.input),
    text: ex.input,
    checked: Boolean(ex.corrected),
    label: ex.label,
    aliases: aliases[ex.sourceUrl ?? ''] ?? {},
    others: [...(others.get(ex.id) ?? new Map()).entries()].map(([name, plan]) => ({ name, plan })),
  }));
}

async function save(body: { id: string; category: string; difficulty: string; equipment: string[]; blocks: unknown[]; aliases: Record<string, string[]> }) {
  const post = posts.find((p) => p.ex.id === body.id);
  if (!post?.ex.sourceUrl) throw new Error('Unknown post');
  const parsed = CorrectionBody.safeParse({ url: post.ex.sourceUrl, category: body.category, difficulty: body.difficulty, equipment: body.equipment, blocks: body.blocks });
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const { url: _url, ...rest } = parsed.data;
  // Exact time, not just the day: it must win over any fix of the same post sent the same day.
  const fix: Correction = { id: `gold-${post.ex.id}`, createdAt: Date.now(), sourceUrl: cleanSourceUrl(post.ex.sourceUrl) ?? post.ex.sourceUrl, ...rest };
  await mkdir(correctionsDir(dataDir), { recursive: true });
  await writeFile(path.join(correctionsDir(dataDir), `${fix.id}.json`), JSON.stringify(fix, null, 2));
  const all = await loadAliases(dataDir);
  const clean = Object.fromEntries(Object.entries(body.aliases ?? {}).map(([k, v]) => [k, v.map((s) => String(s).trim()).filter(Boolean)]).filter(([, v]) => Boolean(v?.length)));
  all[post.ex.sourceUrl] = clean;
  await writeFile(aliasesFile(dataDir), JSON.stringify(all, null, 2));
  await refresh();
  // Say so when the answer didn't take, instead of a silent "ok".
  if (!posts.find((p) => p.ex.id === body.id)?.ex.corrected) throw new Error('Saved, but the answer was not picked up for this post');
}

function sendVideo(req: http.IncomingMessage, res: http.ServerResponse, file: string) {
  const size = statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
  if (m) {
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    res.writeHead(206, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': size });
    createReadStream(file).pipe(res);
  }
}

const json = (res: http.ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(PAGE);
    } else if (req.method === 'GET' && url.pathname === '/api/posts') {
      json(res, 200, await listPosts());
    } else if (req.method === 'GET' && url.pathname.startsWith('/video/')) {
      const job = url.pathname.slice(7);
      const post = posts.find((p) => p.job === job);
      if (!post?.video || !existsSync(post.video)) return json(res, 404, { error: 'No video' });
      sendVideo(req, res, post.video);
    } else if (req.method === 'GET' && url.pathname.startsWith('/still/')) {
      // A live-server post has no video here: its kept stills, by index.
      const [job, n] = url.pathname.slice(7).split('/');
      const f = posts.find((p) => p.job === job)?.frames[Number(n)];
      if (!f || !existsSync(f.file)) return json(res, 404, { error: 'No still' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      createReadStream(f.file).pipe(res);
    } else if (req.method === 'POST' && url.pathname === '/api/save') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      await save(JSON.parse(raw));
      json(res, 200, { ok: true });
    } else json(res, 404, { error: 'Not found' });
  } catch (e) {
    json(res, 400, { error: (e as Error).message });
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Checking page for ${posts.length} test posts: http://localhost:${port}`);
  console.log('Press Ctrl+C when you are done. Then run npm run model-test: it scores every model against your answers.');
});

const PAGE = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Check workouts</title>
<style>
:root { color-scheme: dark; --bg:#0b0d0c; --card:#151917; --line:#2a302d; --text:#eef2ef; --dim:#8c958f; --lime:#c6f432; --warn:#ffb547; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.4 -apple-system, system-ui, sans-serif; display:grid; grid-template-columns: 240px 1fr; height:100vh; }
nav { border-right:1px solid var(--line); overflow:auto; padding:12px; }
nav h1 { font-size:15px; margin:4px 4px 12px; }
nav button { display:flex; gap:8px; width:100%; text-align:left; background:none; border:0; color:var(--text); padding:8px; border-radius:8px; cursor:pointer; font:inherit; }
nav button.on { background:var(--card); }
nav .dot { width:10px; height:10px; border-radius:50%; border:2px solid var(--dim); margin-top:4px; flex:none; }
nav .dot.done { background:var(--lime); border-color:var(--lime); }
main { display:grid; grid-template-columns: minmax(280px, 380px) 1fr; gap:20px; padding:20px; overflow:hidden; }
.left { overflow:auto; }
video { width:100%; max-height:62vh; background:#000; border-radius:12px; }
.stills { display:grid; grid-template-columns: repeat(3, 1fr); gap:6px; max-height:62vh; overflow:auto; }
.stills figure { margin:0; } .stills img { width:100%; border-radius:6px; display:block; } .stills figcaption { font-size:11px; color:var(--dim); }
.speeds button, .small { background:var(--card); border:1px solid var(--line); color:var(--text); border-radius:6px; padding:3px 8px; cursor:pointer; font:inherit; font-size:12px; }
.speeds { display:flex; gap:6px; margin:8px 0; }
pre { white-space:pre-wrap; color:var(--dim); font:12px/1.4 ui-monospace, monospace; background:var(--card); padding:10px; border-radius:8px; }
.right { overflow:auto; padding-bottom:80px; }
.top { display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin-bottom:12px; }
.top a { color:var(--dim); }
.top select { width:auto; }
.blabels { display:grid; grid-template-columns: 2fr 1fr 80px 110px 100px 80px 80px; gap:8px; color:var(--dim); font-size:12px; margin-bottom:4px; }
.block { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:12px; }
.row { display:grid; grid-template-columns: 2.6fr 1.6fr 88px 84px 60px 64px 60px 28px; gap:6px; align-items:start; margin:6px 0; }
.head { color:var(--dim); font-size:12px; }
input, select { width:100%; background:#0f1211; color:var(--text); border:1px solid var(--line); border-radius:6px; padding:5px 6px; font:inherit; }
input[type=checkbox] { width:auto; margin-top:8px; }
.hint { display:flex; flex-wrap:wrap; gap:4px; margin-top:3px; }
.hint span { font-size:11px; color:var(--warn); border:1px solid #4a3a1e; border-radius:4px; padding:0 4px; }
.hint button.name { font:11px system-ui; color:var(--warn); background:none; border:1px solid #4a3a1e; border-radius:4px; padding:0 4px; cursor:pointer; }
.hint button.name.ok { color:#0b0d0c; background:var(--lime); border-color:var(--lime); }
.bhead { display:grid; grid-template-columns: 2fr 1fr 80px 110px 100px 80px 80px; gap:8px; align-items:start; }
.actions { position:fixed; bottom:0; right:0; left:240px; padding:12px 20px; background:linear-gradient(transparent, var(--bg) 30%); display:flex; gap:10px; justify-content:flex-end; align-items:center; }
.primary { background:var(--lime); color:#0b0d0c; border:0; border-radius:10px; padding:10px 18px; font:600 14px system-ui; cursor:pointer; }
.msg { color:var(--dim); }
.legend { color:var(--dim); font-size:12px; margin-bottom:10px; }
.legend span { color:var(--warn); }
</style></head><body>
<nav><h1>Check workouts</h1><div id="list"></div></nav>
<main><div class="left" id="left"></div><div class="right" id="right"></div></main>
<div class="actions"><span class="msg" id="msg"></span><button class="primary" id="save">Save and next</button></div>
<script>
let posts = [], cur = 0, form = null;
const $ = (tag, attrs = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'text') el.textContent = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'checked' || k === 'value') el[k] = v; else el.setAttribute(k, v); } for (const c of kids.flat()) if (c) el.append(c); return el; };
const key = (n) => [...new Set(String(n).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).map((w) => w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))].sort().join(' ');
const amountOf = (e) => e.mode === 'reps' ? (e.reps ?? '') + ' reps' : e.mode === 'time' ? (e.durationSec ?? '') + ' s' : (e.distanceM ?? '') + ' m';

async function load() {
  posts = await (await fetch('/api/posts')).json();
  renderList(); open(Math.max(0, posts.findIndex((p) => !p.checked)));
}
function renderList() {
  const list = document.getElementById('list'); list.replaceChildren();
  posts.forEach((p, i) => list.append($('button', { class: i === cur ? 'on' : '', onclick: () => open(i) }, $('span', { class: 'dot' + (p.checked ? ' done' : '') }), $('span', { text: (i + 1) + '. ' + p.coach }))));
}
function open(i) {
  cur = i; const p = posts[i];
  form = { category: p.label.category, difficulty: p.label.difficulty, equipment: p.label.equipment, blocks: structuredClone(p.label.blocks), aliases: structuredClone(p.aliases || {}) };
  renderList();
  const left = document.getElementById('left'); left.replaceChildren();
  if (p.hasVideo) {
    const v = $('video', { src: '/video/' + p.job, controls: '', playsinline: '' });
    left.append(v, $('div', { class: 'speeds' }, ...[0.5, 0.75, 1, 1.5].map((r) => $('button', { text: r + 'x', onclick: () => { v.playbackRate = r; } }))));
  } else {
    // From the live server: only the stills the AI saw. Open the post for the video itself.
    left.append($('div', { class: 'legend' }, 'No video on this Mac for this post: these are the stills the AI saw. Use "Open post" to watch it.'),
      $('div', { class: 'stills' }, ...p.stills.map((t, i) => $('figure', {}, $('img', { src: '/still/' + p.job + '/' + i, loading: 'lazy' }), $('figcaption', { text: t + ' s' })))));
  }
  left.append($('pre', { text: p.text }));
  renderForm(); document.getElementById('msg').textContent = p.checked ? 'Checked earlier. Saving again replaces your answer.' : '';
}
/** Each other model's move for a move in your answer: same name first, else the same place in the block. */
function matchFor(other, bi, ei, name) {
  const all = other.blocks.flatMap((b, i) => b.exercises.map((e, j) => ({ e, i, j })));
  return all.find((x) => key(x.e.name) === key(name)) || all.find((x) => x.i === bi && x.j === ei);
}
/** Other models' names for this move, as buttons: a click adds the name to "Also OK" (again removes it). */
function nameHints(e, otherNames, missing, getInput) {
  const box = $('div', { class: 'hint' });
  const draw = () => {
    box.replaceChildren();
    const list = form.aliases[e.name] || [];
    for (const [name, models] of otherNames) {
      const on = list.some((a) => key(a) === key(name));
      box.append($('button', { class: 'name' + (on ? ' ok' : ''), title: (on ? 'Accepted. Click to remove. ' : 'Click to accept this name. ') + 'Said by ' + models.join(', '), text: (on ? '✓ ' : '') + name, onclick: () => {
        const cur = form.aliases[e.name] || [];
        form.aliases[e.name] = on ? cur.filter((a) => key(a) !== key(name)) : [...cur, name];
        getInput().value = form.aliases[e.name].join(', ');
        draw();
      } }));
    }
    if (missing.length) box.append($('span', { text: 'missing in ' + missing.join(', ') }));
  };
  draw();
  box.redraw = draw;
  return box;
}
function hints(list) { const h = $('div', { class: 'hint' }); for (const t of list) h.append($('span', { text: t })); return h; }
function renderForm() {
  const p = posts[cur], right = document.getElementById('right'); right.replaceChildren();
  right.append($('div', { class: 'top' },
    $('strong', { text: p.coach }), p.url ? $('a', { href: p.url, target: '_blank', text: 'Open post' }) : null,
    sel(['strength', 'hiit', 'cardio', 'mobility', 'core', 'mixed'], form.category, (v) => (form.category = v)),
    sel(['beginner', 'intermediate', 'advanced'], form.difficulty, (v) => (form.difficulty = v))));
  right.append($('div', { class: 'legend' }, 'Fix anything that is wrong for this video. ', $('span', { text: 'Orange' }), ' = what another model said where it differs (' + (p.others.map((o) => o.name).join(', ') || 'no earlier runs') + '). "Also OK" names: other names you would accept, comma separated.'));
  form.blocks.forEach((b, bi) => {
    const roundsHint = p.others.map((o) => o.plan.blocks[bi] && o.plan.blocks[bi].rounds !== b.rounds ? o.name + ': ' + o.plan.blocks[bi].rounds : null).filter(Boolean);
    if (p.others.some((o) => o.plan.blocks.length !== form.blocks.length) && bi === 0) roundsHint.push(...p.others.filter((o) => o.plan.blocks.length !== form.blocks.length).map((o) => o.name + ': ' + o.plan.blocks.length + ' blocks'));
    const fmtOf = (x) => (x.format ? x.format + (x.timeCapSec ? ' ' + Math.round(x.timeCapSec / 60) + ' min' : '') : 'none');
    const formatHint = p.others.map((o) => o.plan.blocks[bi] && fmtOf(o.plan.blocks[bi]) !== fmtOf(b) && o.plan.blocks[bi].format !== undefined ? o.name + ': ' + fmtOf(o.plan.blocks[bi]) : null).filter(Boolean);
    const box = $('div', { class: 'block' },
      $('div', { class: 'blabels' }, ...['Block', 'Kind', 'Rounds', 'Rest after round s', 'Timed format', 'Time min', 'EMOM every s'].map((t) => $('div', { text: t }))),
      $('div', { class: 'bhead' },
        $('input', { value: b.title, oninput: (e) => (b.title = e.target.value) }),
        sel(['warmup', 'main', 'circuit', 'finisher', 'cooldown'], b.kind, (v) => (b.kind = v)),
        $('div', {}, $('input', { type: 'number', min: '1', value: b.rounds, title: 'Rounds', oninput: (e) => (b.rounds = Number(e.target.value)) }), hints(roundsHint)),
        $('input', { type: 'number', min: '0', value: b.restBetweenRoundsSec, title: 'Rest between rounds (s)', oninput: (e) => (b.restBetweenRoundsSec = Number(e.target.value)) }),
        $('div', {}, sel(['none', 'amrap', 'emom', 'for_time', 'tabata'], b.format || 'none', (v) => (b.format = v === 'none' ? null : v)), hints(formatHint)),
        $('input', { type: 'number', min: '0', value: b.timeCapSec ? Math.round(b.timeCapSec / 60) : '', title: 'AMRAP/EMOM length or For time cap, in minutes', oninput: (e) => (b.timeCapSec = e.target.value ? Number(e.target.value) * 60 : null) }),
        $('input', { type: 'number', min: '0', value: b.everySec ?? '', title: 'EMOM: a new round every N seconds', oninput: (e) => (b.everySec = e.target.value ? Number(e.target.value) : null) })),
      $('div', { class: 'row head' }, ...['Move', 'Also OK', 'Type', 'Amount', 'Sets', 'Rest s', 'Per side', ''].map((t) => $('div', { text: t }))));
    b.exercises.forEach((e, ei) => {
      const diffs = { amount: [], sets: [], rest: [], side: [] };
      const otherNames = new Map(), missing = [];
      for (const o of p.others) {
        const m = matchFor(o.plan, bi, ei, e.name);
        if (!m) { missing.push(o.name); continue; }
        if (key(m.e.name) !== key(e.name)) { const n = otherNames.get(m.e.name) || []; n.push(o.name); otherNames.set(m.e.name, n); }
        if (amountOf(m.e) !== amountOf(e)) diffs.amount.push(o.name + ': ' + amountOf(m.e));
        if (m.e.sets !== e.sets) diffs.sets.push(o.name + ': ' + m.e.sets);
        if (Math.abs(m.e.restSec - e.restSec) > 5) diffs.rest.push(o.name + ': ' + m.e.restSec);
        if (m.e.perSide !== e.perSide) diffs.side.push(o.name + ': ' + (m.e.perSide ? 'yes' : 'no'));
      }
      const amountInput = () => {
        const field = e.mode === 'reps' ? 'reps' : e.mode === 'time' ? 'durationSec' : 'distanceM';
        return $('input', { type: 'number', min: '0', value: e[field] ?? '', title: e.mode === 'reps' ? 'Reps' : e.mode === 'time' ? 'Seconds' : 'Metres', oninput: (ev) => { e[field] = ev.target.value === '' ? null : Number(ev.target.value); } });
      };
      const amountCell = $('div', {}, amountInput(), hints(diffs.amount));
      const alsoOk = $('input', { value: (form.aliases[e.name] || []).join(', '), placeholder: otherNames.size ? 'Click a name below the move' : '', oninput: (ev) => { form.aliases[e.name] = ev.target.value.split(',').map((s) => s.trim()).filter(Boolean); nh.redraw(); } });
      const nh = nameHints(e, otherNames, missing, () => alsoOk);
      box.append($('div', { class: 'row' },
        $('div', {}, $('input', { value: e.name, onchange: (ev) => { const old = e.name; e.name = ev.target.value; if (form.aliases[old]) { form.aliases[e.name] = form.aliases[old]; delete form.aliases[old]; } } }), nh),
        alsoOk,
        sel(['reps', 'time', 'distance'], e.mode, (v) => { e.mode = v; e.reps = v === 'reps' ? e.reps : null; e.durationSec = v === 'time' ? e.durationSec : null; e.distanceM = v === 'distance' ? e.distanceM : null; renderForm(); }),
        amountCell,
        $('div', {}, $('input', { type: 'number', min: '1', value: e.sets, oninput: (ev) => (e.sets = Number(ev.target.value)) }), hints(diffs.sets)),
        $('div', {}, $('input', { type: 'number', min: '0', value: e.restSec, oninput: (ev) => (e.restSec = Number(ev.target.value)) }), hints(diffs.rest)),
        $('div', {}, $('input', { type: 'checkbox', checked: e.perSide, onchange: (ev) => (e.perSide = ev.target.checked) }), hints(diffs.side)),
        $('button', { class: 'small', text: '×', title: 'Remove move', onclick: () => { b.exercises.splice(ei, 1); renderForm(); } })));
    });
    box.append($('div', { class: 'top' },
      $('button', { class: 'small', text: '+ Move', onclick: () => { b.exercises.push({ name: '', mode: 'reps', reps: 10, durationSec: null, distanceM: null, sets: 1, restSec: 0, perSide: false, equipment: [], clipStartSec: null, clipEndSec: null }); renderForm(); } }),
      $('button', { class: 'small', text: 'Remove block', onclick: () => { form.blocks.splice(bi, 1); renderForm(); } })));
    right.append(box);
  });
  right.append($('button', { class: 'small', text: '+ Block', onclick: () => { form.blocks.push({ title: 'Block', kind: 'main', rounds: 1, restBetweenRoundsSec: 0, exercises: [{ name: '', mode: 'reps', reps: 10, durationSec: null, distanceM: null, sets: 1, restSec: 0, perSide: false, equipment: [], clipStartSec: null, clipEndSec: null }] }); renderForm(); } }));
}
function sel(options, value, onchange) { return $('select', { onchange: (e) => onchange(e.target.value) }, ...options.map((o) => { const op = $('option', { value: o, text: o }); op.selected = o === value; return op; })); }
document.getElementById('save').addEventListener('click', async () => {
  const p = posts[cur], msg = document.getElementById('msg');
  const blocks = form.blocks.map((b) => ({ title: b.title, kind: b.kind, rounds: b.rounds, restBetweenRoundsSec: b.restBetweenRoundsSec, format: b.format || null, timeCapSec: b.format && b.format !== 'tabata' ? b.timeCapSec || null : null, everySec: b.format === 'emom' ? b.everySec || 60 : null, exercises: b.exercises.map((e) => ({ name: e.name.trim(), mode: e.mode, durationSec: e.durationSec ?? null, reps: e.reps ?? null, distanceM: e.distanceM ?? null, sets: e.sets, restSec: e.restSec, perSide: e.perSide, equipment: e.equipment || [], clipStartSec: e.clipStartSec ?? null, clipEndSec: e.clipEndSec ?? null })) }));
  const names = new Set(blocks.flatMap((b) => b.exercises.map((e) => e.name)));
  const aliases = Object.fromEntries(Object.entries(form.aliases).filter(([k, v]) => names.has(k) && v.length));
  const r = await fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id, category: form.category, difficulty: form.difficulty, equipment: form.equipment, blocks, aliases }) });
  const out = await r.json();
  if (!r.ok) { msg.textContent = 'Not saved: ' + out.error; return; }
  p.checked = true; p.label = { ...p.label, category: form.category, difficulty: form.difficulty, blocks }; p.aliases = aliases;
  const next = posts.findIndex((x, i) => i > cur && !x.checked);
  const left = posts.filter((x) => !x.checked).length;
  if (next >= 0) open(next); else { renderList(); msg.textContent = left ? left + ' left to check.' : 'All ' + posts.length + ' checked. Close this tab, press Ctrl+C in Terminal and run npm run model-test.'; }
});
load();
</script></body></html>`;
