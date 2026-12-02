// 실제 수업 속도(연출 시간 그대로)로 결과 연출·시상대 화면을 캡처
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const SHOTS = process.argv[2] || '/tmp/gembag-visual';
mkdirSync(SHOTS, { recursive: true });
const ROOT = new URL('../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html?local`; // 테스트는 로컬 모드
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const ctx = await browser.newContext();
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const host = await ctx.newPage();
host.on('pageerror', (e) => errors.push(e.message));
host.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await host.setViewportSize({ width: 1600, height: 900 });
await host.goto(`${BASE}#/host`);
await host.getByRole('button', { name: '모둠 수 줄이기' }).click({ clickCount: 2 }); // 4모둠
await host.getByRole('button', { name: '방 만들기' }).click();
await host.waitForSelector('.room-code b');
const room = (await host.textContent('.room-code b')).trim();
const tab = await ctx.newPage();
tab.on('pageerror', (e) => errors.push(e.message));
await tab.setViewportSize({ width: 800, height: 1180 });
await tab.goto(`${BASE}#/play/${room}`);
await tab.locator('.picker-btn').first().click();
await host.waitForSelector('.team-slot.joined');
await host.getByRole('button', { name: '게임 시작' }).click();

const state = () => host.evaluate(() => window.__gembag);
const got = new Set();
const t0 = Date.now();
while (Date.now() - t0 < 200_000 && got.size < 5) {
  const s = await state();
  if (s.phase === 'quiz') { await host.getByRole('button', { name: '⏭ 넘기기' }).click(); await sleep(200); continue; }
  if (s.phase === 'quizReveal') { await host.getByRole('button', { name: '⏭ 넘기기' }).click(); await sleep(200); continue; }
  if (s.phase === 'drawing') {
    if (s.revealUntil && Date.now() < s.revealUntil) { await sleep(150); continue; }
    const k = s.lastDraw?.kind;
    if (k && (k === 'blocked' || k === 'ruby') && !got.has(k)) {
      got.add(k);
      await host.screenshot({ path: `${SHOTS}/host-${k}.png` });
      if (s.turn.teamId === 1) await tab.screenshot({ path: `${SHOTS}/tab-${k}.png` });
    }
    const pts = s.turn.hand.reduce((a, g) => a + { D: 2, R: 3, S: 4, P: 1, G: 8, E: 1 }[g], 0);
    const stopNow = !s.turn.forced && pts >= 14 && got.has('bust') && !got.has('bank');
    await host.getByRole('button', { name: stopNow ? '멈추기' : '꺼내기', exact: true }).click();
    await sleep(100);
    continue;
  }
  if (s.phase === 'turnEnd') {
    const type = s.turn.outcome.type;
    if (!got.has(type)) {
      got.add(type);
      await sleep(type === 'bust' || type === 'combo' ? 2300 : 900);
      await host.screenshot({ path: `${SHOTS}/host-end-${type}.png` });
      if (s.turn.teamId === 1) await tab.screenshot({ path: `${SHOTS}/tab-end-${type}.png` });
    }
    await host.getByRole('button', { name: '⏭ 넘기기' }).click().catch(() => {});
    await sleep(300);
    continue;
  }
  if (s.phase === 'finished') break;
  await sleep(200);
}
console.log('캡처한 장면:', [...got].join(', '));
// 결과 화면
await host.getByRole('button', { name: '🏁 게임 종료' }).click().catch(() => {});
await host.getByRole('button', { name: /정말 종료/ }).click().catch(() => {});
await host.waitForSelector('.results');
await sleep(3000);
await host.screenshot({ path: `${SHOTS}/host-results.png`, fullPage: true });
await browser.close();
server.close();
console.log(errors.length ? `오류: ${errors.join('\n')}` : '콘솔 오류 0건');
