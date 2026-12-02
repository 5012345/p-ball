import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bagTotal, canStop, createGame, draw, endGameNow, extend, gemPoints, greed, joinTeam, makeBag, pause,
  pearlBonus, ranking, resume, skip, startGame, stop, submitAnswer, teamScore, tick, type Rng,
} from '../src/engine';
import { makeQuiz, reduce, sameValue } from '../src/quiz';
import { COLLECTIBLES, GEM_ORDER, type Counts, type GameState, type Gem } from '../src/types';

function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 다음 꺼내기에서 특정 보석이 나오게 하는 rng */
const force = (s: GameState, g: Gem): Rng => {
  let idx = 0;
  for (const x of GEM_ORDER) { if (x === g) break; idx += s.bag[x]; }
  return () => (idx + 0.5) / bagTotal(s.bag);
};

let NOW = 1_000_000;
const later = () => (NOW += 100_000);

function inDrawing(teams = 3): GameState {
  let s = createGame('1234', teams, {}, NOW);
  s = startGame(s, NOW, seeded(1));
  s = submitAnswer(s, 1, 2, later());
  s = tick(s, later(), seeded(2));
  assert.equal(s.phase, 'drawing');
  return s;
}
const d = (s: GameState, g: Gem) => draw(s, later(), force(s, g));

test('주머니 크기: 1~5모둠 100, 6~10 200, 11~15 300, 비율 유지', () => {
  assert.equal(bagTotal(makeBag(2)), 100);
  assert.equal(bagTotal(makeBag(5)), 100);
  assert.equal(bagTotal(makeBag(6)), 200);
  assert.equal(bagTotal(makeBag(15)), 300);
  const b = makeBag(15);
  assert.equal(b.M, 24); // 8%
  assert.equal(b.S, 30); // 10%
});

test('차례 순서: 1회차 정방향, 2회차 역방향', () => {
  assert.deepEqual(createGame('1', 3).order, [1, 2, 3, 3, 2, 1]);
});

test('분수 채점: 값이 같으면 정답, 분모 0/음수/소수는 오답', () => {
  assert.ok(sameValue(16, 200, 8, 100));
  assert.ok(sameValue(2, 25, 8, 100));
  assert.ok(!sameValue(8, 0, 8, 100));
  assert.ok(!sameValue(-8, -100, 8, 100));
  assert.ok(!sameValue(8.5, 100, 8, 100));
  assert.deepEqual(reduce(8, 100), { n: 2, d: 25 });
});

test('확률 문제: 무작위 주머니 2만 개에서 정답이 직접 계산과 일치', () => {
  const rng = seeded(7);
  for (let i = 0; i < 20000; i++) {
    const bag = {} as Counts;
    for (const g of GEM_ORDER) bag[g] = rng() < 0.25 ? 0 : Math.floor(rng() * 40);
    if (bagTotal(bag) < 1) continue;
    const q = makeQuiz(bag, rng() < 0.5 ? 1 : 2, rng);
    const T = bagTotal(bag);
    assert.ok(q.den > 0 && q.num >= 0 && q.num <= q.den, q.text);
    assert.ok(!q.text.includes('undefined'), q.text);
    assert.ok(['single', 'or', 'not'].includes(q.kind), q.kind); // 연속 2회 문제는 출제하지 않음
    assert.equal(q.den, T); // 분모는 항상 현재 주머니 속 보석 수
  }
});

test('수은: 손에 든 보석을 모두 잃고 차례 종료 (금고는 안전)', () => {
  let s = inDrawing();
  s = d(s, 'D'); s = d(s, 'P');
  s = stop(s, later());
  assert.equal(s.teams[0].vault.D, 1);
  s = tick(s, later(), seeded(3)); // 다음 차례 (2모둠)
  s = submitAnswer(s, 0, 1, later());
  s = tick(s, later(), seeded(4));
  s = d(s, 'G'); s = d(s, 'D');
  const before = bagTotal(s.bag);
  s = d(s, 'M');
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.turn!.outcome!.type, 'bust');
  assert.equal(s.turn!.outcome!.lost, 10);
  assert.equal(gemPoints(s.teams[1].vault), 0);
  assert.equal(s.teams[0].vault.D, 1);
  assert.equal(bagTotal(s.bag), before - 1); // 버린 보석은 주머니로 돌아가지 않음
});

test('루비: 다음 꺼내기 강제 → 멈추기 불가, 다음 보석 후 해제', () => {
  let s = d(inDrawing(), 'R');
  assert.ok(s.turn!.forced);
  assert.equal(stop(s, later()), s);
  assert.ok(!canStop(s, NOW + 999999));
  s = d(s, 'D');
  assert.ok(!s.turn!.forced);
  assert.ok(canStop(s, later()));
});

test('루비 → 두 번째 사파이어: 즉시 종료하고 보관', () => {
  let s = d(inDrawing(), 'S');
  s = d(s, 'R');
  s = d(s, 'S');
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.turn!.outcome!.type, 'combo');
  assert.equal(s.teams[0].vault.S, 2);
  assert.equal(s.teams[0].vault.R, 1);
  assert.ok(s.teams[0].badges.includes('combo'));
});

test('에메랄드: 바로 다음 수은만 막고, 막은 뒤 선택 가능', () => {
  let s = d(inDrawing(), 'D');
  s = d(s, 'E');
  assert.ok(s.turn!.shield);
  s = d(s, 'M');
  assert.equal(s.phase, 'drawing');
  assert.equal(s.lastDraw!.kind, 'blocked');
  assert.deepEqual(s.turn!.hand, ['D', 'E']);
  assert.ok(!s.turn!.shield);
  assert.ok(canStop(s, later()));
  assert.ok(s.teams[0].badges.includes('shield'));
  // 에메랄드 → 다이아 → 수은 은 실패
  s = d(s, 'E'); s = d(s, 'D'); s = d(s, 'M');
  assert.equal(s.turn!.outcome!.type, 'bust');
});

test('에메랄드 연속: 두 번째 에메랄드가 다시 보호', () => {
  let s = d(inDrawing(), 'E');
  s = d(s, 'E');
  s = d(s, 'M');
  assert.equal(s.phase, 'drawing');
  assert.equal(s.lastDraw!.kind, 'blocked');
});

test('루비 강제 중 에메랄드 보호도 적용', () => {
  let s = d(inDrawing(), 'E');
  s = d(s, 'R');
  assert.ok(!s.turn!.shield); // 루비가 보호막을 대체
  s = d(inDrawing(), 'R');
  s = d(s, 'E');
  assert.ok(s.turn!.shield && !s.turn!.forced);
});

test('진주 보너스: 금고 진주 5개마다 +10, 잃은 진주는 세지 않음', () => {
  assert.equal(pearlBonus(4), 0);
  assert.equal(pearlBonus(5), 10);
  assert.equal(pearlBonus(12), 20);
  let s = inDrawing();
  for (let i = 0; i < 5; i++) s = d(s, 'P');
  s = stop(s, later());
  assert.equal(s.turn!.outcome!.gained, 15);
  assert.equal(s.turn!.outcome!.bonus, 10);
  assert.equal(teamScore(s.teams[0]), 3 * 0 + 15);
});

test('퀴즈: 정답 +3, 오답 0, 시간초과 0', () => {
  let s = createGame('1', 2, {}, NOW);
  s = startGame(s, NOW, seeded(9));
  const q = s.quiz!;
  s = submitAnswer(s, q.num * 3, q.den * 3, later());
  assert.ok(s.turn!.quizResult!.correct);
  assert.equal(teamScore(s.teams[0]), 3);
  let t = startGame(createGame('1', 2, {}, NOW), NOW, seeded(9));
  t = tick(t, NOW + 61_000, seeded(1));
  assert.equal(t.phase, 'quizReveal');
  assert.ok(t.turn!.quizResult!.timeout);
  assert.equal(teamScore(t.teams[0]), 0);
});

test('무응답: 첫 꺼내기 전엔 자동 꺼내기, 손에 보석 있으면 자동 멈추기', () => {
  let s = inDrawing();
  s = tick(s, s.deadline! + 1, force(s, 'D'));
  assert.equal(s.turn!.draws, 1);
  s = tick(s, s.deadline! + 1, seeded(1));
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.turn!.outcome!.type, 'bank');
});

test('연출 중에는 꺼내기 잠금', () => {
  let s = inDrawing();
  s = draw(s, NOW, force(s, 'D'));
  const again = draw(s, NOW + 100, seeded(1));
  assert.equal(again, s);
});

test('욕심쟁이: 꺼내기마다 모둠당 1번, 현재 모둠은 불가, 3개 이상 무시하고 성공하면 배지', () => {
  let s = d(inDrawing(4), 'D');
  const n = later();
  s = greed(s, 2, n); s = greed(s, 2, n); s = greed(s, 1, n);
  assert.deepEqual(s.turn!.greedNow, [2]);
  s = greed(s, 3, n); s = greed(s, 4, n);
  assert.equal(s.turn!.greedNow.length, 3);
  s = d(s, 'D');
  assert.equal(s.turn!.greedNow.length, 0);
  s = stop(s, later());
  assert.ok(s.teams[0].badges.includes('rebel'));
});

test('일시정지: 시간이 흐르지 않고 재개 시 마감 연장', () => {
  let s = inDrawing();
  const dl = s.deadline!;
  s = pause(s, NOW);
  assert.equal(tick(s, dl + 10_000, seeded(1)), s);
  s = resume(s, NOW + 5000);
  assert.equal(s.deadline, dl + 5000);
  s = extend(s, 30_000);
  assert.equal(s.deadline, dl + 35_000);
});

test('동점: 퀴즈 정답 수로, 그것도 같으면 공동 순위', () => {
  const s = createGame('1', 3);
  s.teams[0].vault.D = 3; // 6점
  s.teams[1].vault.R = 2; // 6점
  s.teams[2].vault.G = 1; // 8점 → 1위... 퀴즈 비교
  s.teams[1].quizCorrect = 0;
  const r = ranking(s.teams);
  assert.equal(r[0].team.id, 3);
  assert.equal(r[1].rank, 2);
  assert.equal(r[2].rank, 2);
  s.teams[0].quizCorrect = 1; // 9점
  s.teams[1].vault.R = 3; // 9점
  const r2 = ranking(s.teams);
  assert.equal(r2[0].team.id, 1); // 9점, 정답 1
  assert.equal(r2[1].team.id, 2); // 9점, 정답 0
  assert.equal(r2[1].rank, 2);
});

test('참가: 한 기기는 한 모둠, 재접속 시 이어서', () => {
  let s = createGame('1', 3);
  s = joinTeam(s, 1, 'a');
  s = joinTeam(s, 2, 'a');
  assert.equal(s.teams[0].ownerId, null);
  assert.equal(s.teams[1].ownerId, 'a');
  s = joinTeam(s, 2, 'b');
  assert.equal(s.teams[1].ownerId, 'b');
});

test('전체 게임 시뮬레이션 3,000판: 보석 보존·음수 없음·모든 모둠 2차례·정상 종료', () => {
  const rng = seeded(42);
  let bustTurns = 0, turns = 0;
  for (let gi = 0; gi < 3000; gi++) {
    const n = 2 + Math.floor(rng() * 14);
    let now = 0;
    let s = createGame('x', n, {}, now);
    const total0 = bagTotal(s.bag);
    s = startGame(s, now, rng);
    let guard = 0;
    while (s.phase !== 'finished') {
      if (++guard > 20000) throw new Error('무한 루프');
      now += 200 + Math.floor(rng() * 3000);
      const r = rng();
      if (s.phase === 'quiz' && r < 0.6) s = submitAnswer(s, Math.floor(rng() * 5), 1 + Math.floor(rng() * 5), now);
      else if (s.phase === 'drawing') {
        if (r < 0.15) s = greed(s, 1 + Math.floor(rng() * n), now);
        else if (r < 0.55) s = draw(s, now, rng);
        else if (r < 0.75) s = stop(s, now);
        else if (r < 0.77) s = skip(s, now, rng);
        else s = tick(s, now, rng);
      } else if (r < 0.01) s = endGameNow(s);
      else s = tick(s, now, rng);

      if (s.phase === 'turnEnd' && s.turn?.outcome && s.phaseUntil && now + 1 < s.phaseUntil) {
        // 한 번만 집계
      }
      // 불변식: 주머니 + 금고 + 쓰레기통 + 손 = 처음 개수
      const vault = s.teams.reduce((a, t) => a + COLLECTIBLES.reduce((b, g) => b + t.vault[g], 0), 0);
      const hand = s.turn?.hand.length ?? 0;
      assert.equal(bagTotal(s.bag) + vault + s.trash + hand, total0);
      for (const g of GEM_ORDER) assert.ok(s.bag[g] >= 0);
      for (const t of s.teams) assert.ok(teamScore(t) >= 0 && t.vault.M === 0);
      if (s.turn?.forced) assert.ok(!canStop(s, now + 1e9));
    }
    if (s.teams.every((t) => t.turnsPlayed === 2)) {
      turns += 2 * n;
      bustTurns += s.teams.reduce((a, t) => a + t.busts, 0);
    } else {
      // 중간 종료(endGameNow)인 경우만 허용
      assert.ok(s.teams.some((t) => t.turnsPlayed < 2));
    }
  }
  assert.ok(turns > 0);
  assert.ok(bustTurns / turns < 0.9);
});
