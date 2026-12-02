// 브라우저 실주행 테스트: 교사 화면 1 + 태블릿 3 (로컬 모드, 빠른 연출)
// 사용: node test/e2e.mjs [스크린샷폴더]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const SHOTS = process.argv[2] || '/tmp/gembag-shots';
mkdirSync(SHOTS, { recursive: true });
const ROOT = new URL('../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html?local`; // 테스트는 로컬 모드

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext();
// 오디오 감시: 페이지마다 AudioContext 생성 횟수 기록
await ctx.addInitScript(() => {
  const AC = window.AudioContext;
  window.__acCount = 0;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acCount++; } };
});
const errors = [];
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${name}] console: ${m.text()}`));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const overflow = [];
const shot = async (page, name) => {
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  if (page !== host) {
    const o = await page.evaluate(() => {
      const bad = [];
      if (document.documentElement.scrollHeight > innerHeight + 2) bad.push('페이지 세로 스크롤');
      if (document.documentElement.scrollWidth > innerWidth + 2) bad.push('페이지 가로 스크롤');
      for (const sel of ['.tb-main', '.tb-analysis']) {
        const el = document.querySelector(sel);
        if (el && el.scrollHeight > el.clientHeight + 2) bad.push(`${sel} 내부 스크롤 ${el.scrollHeight - el.clientHeight}px`);
      }
      return bad;
    });
    if (o.length) overflow.push(`${name} (${(await page.viewportSize()).width}x${(await page.viewportSize()).height}): ${o.join(', ')}`);
  }
};

// ── 교사 화면
const host = await ctx.newPage();
watch(host, 'host');
await host.setViewportSize({ width: 1600, height: 900 });
await host.goto(`${BASE}#/`);
await shot(host, '00-landing');
await host.goto(`${BASE}#/host?fast`);
await host.getByRole('button', { name: '모둠 수 줄이기' }).click({ clickCount: 3 });
await shot(host, '01-setup');
await host.getByRole('button', { name: '방 만들기' }).click();
await host.waitForSelector('.room-code b');
const room = (await host.textContent('.room-code b')).trim();
console.log('방 번호', room);

// ── 태블릿 3대
const tabs = [];
for (let i = 1; i <= 3; i++) {
  const p = await ctx.newPage();
  watch(p, `tab${i}`);
  await p.setViewportSize(i === 2 ? { width: 1280, height: 720 } : { width: 1180, height: 820 }); // 가로 모드 (2번은 브라우저 주소창을 뺀 갤럭시탭 크기)
  await p.goto(`${BASE}#/play/${room}`);
  await p.waitForSelector('.picker-btn');
  if (i === 1) await shot(p, '02-tablet-picker');
  await p.locator('.picker-btn').nth(i - 1).click();
  tabs.push(p);
}
await host.waitForFunction(() => document.querySelectorAll('.team-slot.joined').length === 3, null, { timeout: 5000 });
await sleep(400);
await shot(host, '03-lobby');
await shot(tabs[0], '04-tablet-lobby');
await host.getByRole('button', { name: '게임 시작' }).click();

const state = () => host.evaluate(() => window.__gembag);
const seen = new Set();
const once = async (key, fn) => { if (!seen.has(key)) { seen.add(key); await fn(); } };
let reloaded = false;
let steps = 0;
const t0 = Date.now();

while (true) {
  if (Date.now() - t0 > 240_000) throw new Error('시간 초과: 게임이 끝나지 않음');
  const s = await state();
  if (s.phase === 'finished') break;
  steps++;
  const active = s.turn.teamId;
  const tab = tabs[active - 1];

  if (s.phase === 'quiz') {
    await tab.waitForSelector('.frac-input input', { timeout: 5000 });
    await once(`quiz-${s.turnIndex === 0}`, async () => {
      await sleep(300);
      await shot(host, '05-host-quiz');
      await shot(tab, '06-tablet-quiz-active');
      for (let k = 0; k < 3; k++) await shot(tabs[k], `06b-quiz-tab${k + 1}`);
      await shot(tabs[active % 3], '07-tablet-quiz-spectator');
    });
    // 관전 모둠: 채점 없는 풀이 저장
    const spect = tabs[active % 3];
    if (await spect.locator('.frac-input input').count()) {
      await spect.locator('input[aria-label="분자"]').fill(String(s.quiz.num));
      await spect.locator('input[aria-label="분모"]').fill(String(s.quiz.den));
      await spect.getByRole('button', { name: '내 답 확인용 저장' }).click();
    }
    const correct = s.turnIndex % 2 === 0;
    await tab.locator('input[aria-label="분자"]').fill(String(correct ? s.quiz.num * 2 : s.quiz.num + 1));
    await tab.locator('input[aria-label="분모"]').fill(String(s.quiz.den * (correct ? 2 : 1)));
    await tab.getByRole('button', { name: '제출' }).click();
    await host.waitForFunction((i) => window.__gembag.phase !== 'quiz' || window.__gembag.turnIndex !== i, s.turnIndex, { timeout: 5000 });
    const s2 = await state();
    if (s2.turn?.quizResult && s2.turn.quizResult.correct !== correct) throw new Error('채점 결과가 예상과 다름');
    await once('reveal', async () => { await sleep(150); await shot(host, '08-host-quiz-reveal'); await shot(tab, '09-tablet-quiz-reveal'); });
    continue;
  }

  if (s.phase === 'drawing') {
    // 태블릿 새로고침 후에도 이어지는지 (1번만)
    if (!reloaded && s.turnIndex === 1 && s.turn.draws === 1) {
      reloaded = true;
      await tab.reload();
      await tab.waitForSelector('.tb-head', { timeout: 5000 });
      console.log('태블릿 새로고침 후 재접속 OK');
    }
    const locked = s.revealUntil && s.hostNow < s.revealUntil;
    await sleep(locked ? 350 : 60);
    const cur = await state();
    if (cur.phase !== 'drawing' || cur.drawSeq !== s.drawSeq) continue;
    const t = cur.turn;
    const ev = cur.lastDraw?.kind;
    if (ev) await once(`ev-${ev}`, async () => { await sleep(900); await shot(host, `10-host-${ev}`); await shot(tab, `11-tablet-${ev}`); for (let k = 0; k < 3; k++) await shot(tabs[k], `11b-${ev}-tab${k + 1}`); });
    // 관전 모둠 손바닥
    if (t.hand.length && !t.forced) {
      for (const sp of tabs.filter((_, i) => i + 1 !== active)) {
        const b = sp.getByRole('button', { name: /욕심쟁이/ });
        if ((await b.count()) && (await b.isEnabled())) await b.click();
      }
      await sleep(120);
      await once('greed', async () => { await sleep(200); await shot(host, '12-host-greed'); await shot(tabs[active % 3], '13-tablet-spectator-greed'); await shot(tab, '14-tablet-active-greed'); });
    }
    const pts = t.hand.reduce((a, g) => a + { D: 2, R: 3, S: 4, P: 1, G: 8, E: 1 }[g], 0);
    const wantStop = !t.forced && t.hand.length > 0 && pts >= 12 + (cur.turnIndex % 3) * 6;
    const btn = wantStop ? tab.locator('.btn-stop') : tab.locator('.btn-draw');
    try {
      await btn.waitFor({ timeout: 3000 });
      if (await btn.isEnabled()) await btn.click();
    } catch { /* 상태가 바뀜 */ }
    continue;
  }

  if (s.phase === 'turnEnd') {
    await once(`end-${s.turn.outcome.type}`, async () => { await sleep(500); await shot(host, `15-host-end-${s.turn.outcome.type}`); await shot(tab, `16-tablet-end-${s.turn.outcome.type}`); });
  }
  await sleep(150);
}

const final0 = await state();
await sleep(1200);
await shot(host, '20-host-results');
// ── 소리 검증: 교사 화면만 소리, 태블릿은 AudioContext 0개
const hostAudio = await host.evaluate(() => ({ count: window.__acCount, log: [...(window.__gembagAudio || [])] }));
const tabAudio = await Promise.all(tabs.map((t) => t.evaluate(() => window.__acCount)));
console.log('교사 화면 소리 기록:', [...new Set(hostAudio.log)].join(', '));
console.log('AudioContext 수 — 교사', hostAudio.count, '/ 태블릿', tabAudio.join(','));
if (tabAudio.some((n) => n > 0)) throw new Error('태블릿에서 오디오가 만들어짐');
for (const need of ['music', 'drumroll', 'tada', 'register']) if (!hostAudio.log.includes(need)) throw new Error(`교사 화면에서 ${need} 소리가 재생되지 않음`);
const drums = hostAudio.log.filter((x) => x === 'drumroll').length;
const reveals = hostAudio.log.filter((x) => ['tada', 'collapse', 'blocked'].includes(x)).length;
console.log(`꺼내기 ${final0.timeline.length}회 · 두구두구 ${drums}회 · 공개음 ${reveals}회 · 수은 무너짐 ${hostAudio.log.filter((x) => x === 'collapse').length}회`);
for (let i = 0; i < 3; i++) await shot(tabs[i], `21-tablet-result-${i + 1}`);
const final = await state();
console.log('진행 단계', steps, '| 꺼낸 횟수', final.timeline.length, '| 배지', final.teams.map((t) => `${t.name}:${t.badges.join(',')}`).join(' '));
console.log('점수', final.teams.map((t) => `${t.name} 금고${JSON.stringify(t.vault)} 퀴즈${t.quizCorrect}/${t.quizAnswered}`).join('\n'));
if (!final.teams.every((t) => t.turnsPlayed === 2)) throw new Error('모든 모둠이 2차례를 하지 못함');

// ── 교사 화면 새로고침 → 이어하기 확인용: 새 게임 후 중간에 새로고침
await host.getByRole('button', { name: '새 게임' }).click();
await host.getByRole('button', { name: '방 만들기' }).click();
await host.waitForSelector('.room-code b');
await host.getByRole('button', { name: '게임 시작' }).click();
await host.waitForSelector('.quiz-panel');
await host.reload();
await host.waitForSelector('.resume-card');
await shot(host, '22-host-resume');
await host.getByRole('button', { name: '이어하기' }).click();
await host.waitForSelector('.pause-overlay');
await shot(host, '23-host-resumed-paused');
await host.getByRole('button', { name: '▶ 계속하기' }).click();
await host.waitForSelector('.quiz-panel');
// 대리 진행: 넘기기 → 꺼내기
await host.getByRole('button', { name: '⏭ 넘기기' }).click();
await host.waitForSelector('.decide-row', { timeout: 5000 });
await host.getByRole('button', { name: '꺼내기', exact: true }).click();
await sleep(1500);
await shot(host, '24-host-proxy-draw');
console.log('교사 화면 새로고침·이어하기·대리 진행 OK');

await browser.close();
server.close();
console.log(overflow.length ? `화면 넘침:\n${overflow.join('\n')}` : '태블릿 화면 넘침 0건');
console.log(errors.length ? `오류 ${errors.length}건:\n${errors.join('\n')}` : '콘솔 오류 0건');
process.exit(errors.length ? 1 : 0);
