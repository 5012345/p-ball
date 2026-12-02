// 실제 연출 속도(빠른 모드 아님)로 N모둠 한 판의 소요 시간 측정
// 학생 역할 봇은 버튼이 열리는 즉시 누름 → '앱이 정한 최소 시간'
// 사용: node test/timing.mjs [모둠수=10] [멈춤점수=15]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';

const TEAMS = Number(process.argv[2] || 10);
const STOP_AT = Number(process.argv[3] || 15);
const ROOT = new URL('../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html?local`;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const ctx = await browser.newContext();
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const host = await ctx.newPage();
host.on('pageerror', (e) => errors.push(e.message));
await host.setViewportSize({ width: 1600, height: 900 });
await host.goto(`${BASE}#/host`);
const diff = TEAMS - 6;
const btn = host.getByRole('button', { name: diff > 0 ? '모둠 수 늘리기' : '모둠 수 줄이기' });
for (let i = 0; i < Math.abs(diff); i++) await btn.click();
await host.getByRole('button', { name: '방 만들기' }).click();
await host.waitForSelector('.room-code b');
const room = (await host.textContent('.room-code b')).trim();

const tabs = [];
for (let i = 1; i <= TEAMS; i++) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`tab${i}: ${e.message}`));
  await p.setViewportSize({ width: 1180, height: 820 });
  await p.goto(`${BASE}#/play/${room}`);
  await p.waitForSelector('.picker-btn');
  await p.locator('.picker-btn').nth(i - 1).click();
  tabs.push(p);
}
await host.waitForFunction((n) => document.querySelectorAll('.team-slot.joined').length === n, TEAMS);
await host.getByRole('button', { name: '게임 시작' }).click();

const state = () => host.evaluate(() => window.__gembag);
const t0 = Date.now();
const turns = [];
let cur = null;
while (true) {
  const s = await state();
  if (s.phase === 'finished') break;
  if (Date.now() - t0 > 40 * 60_000) throw new Error('40분 초과');
  if (!cur || cur.idx !== s.turnIndex) {
    if (cur) turns.push(cur);
    cur = { idx: s.turnIndex, team: s.turn.teamId, start: Date.now(), draws: 0, outcome: '' };
  }
  cur.draws = s.turn.draws;
  cur.outcome = s.turn.outcome?.type ?? cur.outcome;
  const tab = tabs[s.turn.teamId - 1];
  try {
    if (s.phase === 'quiz') {
      if (await tab.locator('.your-turn').count()) {
        await tab.locator('input[aria-label="분자"]').fill(String(s.quiz.num));
        await tab.locator('input[aria-label="분모"]').fill(String(s.quiz.den));
        await tab.getByRole('button', { name: '제출' }).click({ timeout: 1000 });
      }
    } else if (s.phase === 'drawing') {
      const pts = s.turn.hand.reduce((a, g) => a + { D: 2, R: 3, S: 4, P: 1, G: 8, E: 1 }[g], 0);
      const stop = !s.turn.forced && s.turn.hand.length > 0 && pts >= STOP_AT;
      const b = tab.locator(stop ? '.btn-stop' : '.btn-draw');
      if ((await b.count()) && (await b.isEnabled())) await b.click({ timeout: 1000 });
    }
  } catch { /* 상태 변경 중 */ }
  await sleep(100);
}
turns.push(cur);
const total = (Date.now() - t0) / 1000;
const final = await state();
await browser.close();
server.close();

const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const durs = turns.map((t, i) => ((turns[i + 1]?.start ?? t0 + total * 1000) - t.start) / 1000);
console.log(JSON.stringify({
  teams: TEAMS, stopAt: STOP_AT, totalSec: Math.round(total), turns: turns.length,
  avgTurnSec: +avg(durs).toFixed(1), minTurnSec: +Math.min(...durs).toFixed(1), maxTurnSec: +Math.max(...durs).toFixed(1),
  avgDraws: +avg(turns.map((t) => t.draws)).toFixed(2), totalDraws: final.timeline.length,
  busts: turns.filter((t) => t.outcome === 'bust').length, errors: errors.length,
}));
