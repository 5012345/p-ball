/**
 * 게임 규칙 엔진 — 모든 함수는 순수 함수(이전 상태를 바꾸지 않고 새 상태를 돌려줌).
 * 변화가 없으면 이전 상태 객체를 그대로 돌려준다.
 * 교사 화면(전자칠판)만 이 함수를 실행하며, 태블릿은 결과 상태를 받아 보여주기만 한다.
 */
import { bagTotal, makeQuiz, sameValue } from './quiz';
import {
  COLLECTIBLES, GEM_INFO, GEM_ORDER, PEARL_BONUS, PEARL_SET, QUIZ_POINTS,
  type BadgeId, type Collectible, type Counts, type DrawKind, type Gem, type GameState, type Outcome,
  type OutcomeType, type Settings, type Team,
} from './types';

export type Rng = () => number;

export const DEFAULT_SETTINGS: Settings = {
  quizSec: 60,
  decideSec: 30,
  revealMs: 1500,
  quizRevealMs: 5000,
  turnEndMs: 4500,
};

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const emptyCounts = (): Counts => ({ D: 0, R: 0, S: 0, P: 0, G: 0, E: 0, M: 0 });
export { bagTotal };

/** 1~5모둠 100개, 6~10모둠 200개, 11~15모둠 300개 */
export const bagMultiplier = (teamCount: number) => (teamCount <= 5 ? 1 : teamCount <= 10 ? 2 : 3);

export function makeBag(teamCount: number): Counts {
  const m = bagMultiplier(teamCount);
  const c = emptyCounts();
  for (const g of GEM_ORDER) c[g] = GEM_INFO[g].per100 * m;
  return c;
}

export const handPoints = (hand: Collectible[]) => hand.reduce((a, g) => a + GEM_INFO[g].points, 0);
export const gemPoints = (c: Counts) => COLLECTIBLES.reduce((a, g) => a + c[g] * GEM_INFO[g].points, 0);
export const pearlBonus = (pearls: number) => Math.floor(pearls / PEARL_SET) * PEARL_BONUS;
export const teamScore = (t: Team) => gemPoints(t.vault) + pearlBonus(t.vault.P) + t.quizCorrect * QUIZ_POINTS;

export interface RankRow {
  team: Team;
  score: number;
  rank: number;
}

/** 점수 → 퀴즈 정답 수 순. 둘 다 같으면 같은 등수(공동). */
export function ranking(teams: Team[]): RankRow[] {
  const rows = teams.map((team) => ({ team, score: teamScore(team), rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.team.quizCorrect - a.team.quizCorrect || a.team.id - b.team.id);
  for (const r of rows) {
    r.rank = 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.team.quizCorrect > r.team.quizCorrect)).length;
  }
  return rows;
}

export function snakeOrder(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i + 1);
  return [...a, ...[...a].reverse()];
}

export function makeTeam(id: number): Team {
  return {
    id, name: `${id}모둠`, vault: emptyCounts(), quizCorrect: 0, quizAnswered: 0,
    turnsPlayed: 0, busts: 0, badges: [], ownerId: null, online: false,
  };
}

export function createGame(room: string, teamCount: number, settings: Partial<Settings> = {}, now = Date.now()): GameState {
  const n = Math.max(2, Math.min(15, Math.floor(teamCount)));
  const bag = makeBag(n);
  return {
    v: 1, room, phase: 'lobby', paused: false, pausedAt: null,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    teams: Array.from({ length: n }, (_, i) => makeTeam(i + 1)),
    order: snakeOrder(n), turnIndex: 0,
    bag, initialBag: { ...bag }, trash: 0,
    quiz: null, turn: null, lastDraw: null, drawSeq: 0,
    deadline: null, revealUntil: null, phaseUntil: null, hostNow: now,
    timeline: '', highlights: { bestBank: null, worstBust: null, mostGreed: null }, badgeFeed: [],
  };
}

export const getTeam = (s: GameState, id: number) => s.teams.find((t) => t.id === id)!;
export const activeTeamId = (s: GameState) => s.turn?.teamId ?? null;
export const roundOf = (s: GameState, idx = s.turnIndex): 1 | 2 => (idx < s.teams.length ? 1 : 2);

function award(s: GameState, teamId: number, badge: BadgeId, now: number) {
  const t = getTeam(s, teamId);
  if (t.badges.includes(badge)) return;
  t.badges.push(badge);
  s.badgeFeed.push({ teamId, badge, at: now });
  if (s.badgeFeed.length > 8) s.badgeFeed = s.badgeFeed.slice(-8);
}

// ───────────────────────── 참가 ─────────────────────────
export function joinTeam(prev: GameState, teamId: number, cid: string): GameState {
  const t = prev.teams.find((x) => x.id === teamId);
  if (!t || (t.ownerId === cid && t.online)) return prev;
  const s = clone(prev);
  // 한 기기는 한 모둠만
  for (const o of s.teams) if (o.ownerId === cid && o.id !== teamId) { o.ownerId = null; o.online = false; }
  const nt = getTeam(s, teamId);
  nt.ownerId = cid;
  nt.online = true;
  return s;
}

export function setOnline(prev: GameState, online: Set<number>): GameState {
  if (prev.teams.every((t) => t.online === online.has(t.id))) return prev;
  const s = clone(prev);
  for (const t of s.teams) t.online = online.has(t.id);
  return s;
}

// ───────────────────────── 진행 ─────────────────────────
export function startGame(prev: GameState, now: number, rng: Rng): GameState {
  if (prev.phase !== 'lobby') return prev;
  const s = clone(prev);
  s.turnIndex = 0;
  startTurn(s, now, rng);
  return s;
}

function startTurn(s: GameState, now: number, rng: Rng) {
  if (s.turnIndex >= s.order.length || bagTotal(s.bag) === 0) {
    finish(s);
    return;
  }
  const round = roundOf(s);
  s.turn = {
    teamId: s.order[s.turnIndex], round, hand: [], drawn: [], shield: false, sapphires: 0,
    forced: false, draws: 0, greedNow: [], greedTotal: 0, defiedGreed: false, quizResult: null, outcome: null,
  };
  s.quiz = makeQuiz(s.bag, round, rng);
  s.phase = 'quiz';
  s.deadline = now + s.settings.quizSec * 1000;
  s.revealUntil = null;
  s.phaseUntil = null;
}

function finish(s: GameState) {
  for (const t of s.teams) {
    if (t.quizAnswered >= 2 && t.quizCorrect >= 2) award(s, t.id, 'genius', s.hostNow);
    if (t.turnsPlayed >= 2 && t.busts === 0) award(s, t.id, 'careful', s.hostNow);
  }
  s.phase = 'finished';
  s.quiz = null;
  s.turn = null;
  s.deadline = null;
  s.revealUntil = null;
  s.phaseUntil = null;
}

/** 확률 문제 답 제출 (num/den이 null이면 시간 초과) */
export function submitAnswer(prev: GameState, num: number | null, den: number | null, now: number): GameState {
  if (prev.phase !== 'quiz' || !prev.turn || !prev.quiz || prev.paused) return prev;
  const s = clone(prev);
  const turn = s.turn!;
  const q = s.quiz!;
  const timeout = num === null || den === null;
  const correct = !timeout && sameValue(num!, den!, q.num, q.den);
  turn.quizResult = { num, den, correct, timeout };
  const t = getTeam(s, turn.teamId);
  t.quizAnswered++;
  if (correct) t.quizCorrect++;
  s.phase = 'quizReveal';
  s.deadline = null;
  s.phaseUntil = now + s.settings.quizRevealMs;
  return s;
}

function toDrawing(s: GameState, now: number) {
  s.phase = 'drawing';
  s.revealUntil = null;
  s.phaseUntil = null;
  s.deadline = now + s.settings.decideSec * 1000;
}

export const canAct = (s: GameState, now: number) =>
  s.phase === 'drawing' && !s.paused && !!s.turn && (s.revealUntil === null || now >= s.revealUntil);

export const canStop = (s: GameState, now: number) =>
  canAct(s, now) && s.turn!.hand.length > 0 && !s.turn!.forced;

export function pickGem(bag: Counts, rng: Rng): Gem {
  const total = bagTotal(bag);
  let r = Math.floor(rng() * total);
  for (const g of GEM_ORDER) {
    if (r < bag[g]) return g;
    r -= bag[g];
  }
  return GEM_ORDER.filter((g) => bag[g] > 0).pop()!;
}

function endTurn(s: GameState, now: number, type: OutcomeType, extra: Partial<Outcome>, delayReveal: boolean) {
  const turn = s.turn!;
  turn.outcome = { type, gained: 0, lost: 0, gems: [], bonus: 0, ...extra };
  getTeam(s, turn.teamId).turnsPlayed++;
  s.phase = 'turnEnd';
  s.deadline = null;
  s.revealUntil = null;
  s.phaseUntil = now + (delayReveal ? s.settings.revealMs : 0) + s.settings.turnEndMs;
}

function bank(s: GameState, now: number, type: 'bank' | 'combo', delayReveal: boolean) {
  const turn = s.turn!;
  const t = getTeam(s, turn.teamId);
  const beforeBonus = pearlBonus(t.vault.P);
  for (const g of turn.hand) t.vault[g]++;
  const bonus = pearlBonus(t.vault.P) - beforeBonus;
  const gained = handPoints(turn.hand) + bonus;
  if (turn.hand.filter((g) => g === 'G').length >= 2) award(s, t.id, 'goldhand', now);
  if (turn.draws >= 8) award(s, t.id, 'brave', now);
  if (turn.defiedGreed) award(s, t.id, 'rebel', now);
  if (t.vault.P >= 10) award(s, t.id, 'pearl', now);
  if (!s.highlights.bestBank || gained > s.highlights.bestBank.points) s.highlights.bestBank = { teamId: t.id, points: gained };
  const gems = [...turn.hand];
  turn.hand = [];
  endTurn(s, now, type, { gained, gems, bonus }, delayReveal);
}

/** 보석 1개 꺼내기 */
export function draw(prev: GameState, now: number, rng: Rng): GameState {
  if (!canAct(prev, now)) return prev;
  const s = clone(prev);
  s.hostNow = now;
  const turn = s.turn!;
  const team = getTeam(s, turn.teamId);

  if (bagTotal(s.bag) === 0) {
    if (turn.hand.length) bank(s, now, 'bank', false);
    else endTurn(s, now, 'empty', {}, false);
    return s;
  }

  if (turn.greedNow.length >= 3 && turn.hand.length > 0) turn.defiedGreed = true;
  turn.greedNow = [];

  const g = pickGem(s.bag, rng);
  s.bag[g]--;
  s.drawSeq++;
  s.timeline += g === 'M' ? '1' : '0';
  turn.draws++;
  turn.drawn.push(g);
  turn.forced = false;

  const event = (kind: DrawKind, lost = 0) => {
    s.lastDraw = { seq: s.drawSeq, teamId: team.id, gem: g, kind, lost };
  };

  if (g === 'M') {
    if (turn.shield) {
      turn.shield = false;
      s.trash++;
      event('blocked');
      award(s, team.id, 'shield', now);
    } else {
      const lost = handPoints(turn.hand);
      const gems = [...turn.hand];
      s.trash += gems.length + 1;
      turn.hand = [];
      team.busts++;
      if (lost >= 15) award(s, team.id, 'unlucky', now);
      if (lost > 0 && (!s.highlights.worstBust || lost > s.highlights.worstBust.lost)) {
        s.highlights.worstBust = { teamId: team.id, lost };
      }
      event('bust', lost);
      endTurn(s, now, 'bust', { lost, gems }, true);
      return s;
    }
  } else {
    turn.hand.push(g);
    turn.shield = g === 'E';
    if (g === 'S') {
      turn.sapphires++;
      if (turn.sapphires >= 2) {
        event('combo');
        award(s, team.id, 'combo', now);
        bank(s, now, 'combo', true);
        return s;
      }
    }
    if (g === 'R') {
      turn.forced = true;
      event('ruby');
    } else if (g === 'E') {
      event('shieldOn');
    } else {
      event('normal');
    }
  }

  s.revealUntil = now + s.settings.revealMs;
  s.deadline = s.revealUntil + s.settings.decideSec * 1000;
  return s;
}

/** 멈추기 → 손에 든 보석을 금고에 보관 */
export function stop(prev: GameState, now: number): GameState {
  if (!canStop(prev, now)) return prev;
  const s = clone(prev);
  s.hostNow = now;
  bank(s, now, 'bank', false);
  return s;
}

/** 관전 모둠의 '욕심쟁이' 손바닥 */
export function greed(prev: GameState, fromTeam: number, now: number): GameState {
  const turn = prev.turn;
  if (!turn || !canStop(prev, now) || fromTeam === turn.teamId || turn.greedNow.includes(fromTeam)) return prev;
  if (!prev.teams.some((t) => t.id === fromTeam)) return prev;
  const s = clone(prev);
  const st = s.turn!;
  st.greedNow.push(fromTeam);
  st.greedTotal++;
  if (!s.highlights.mostGreed || st.greedTotal > s.highlights.mostGreed.count) {
    s.highlights.mostGreed = { teamId: st.teamId, count: st.greedTotal };
  }
  return s;
}

function nextTurn(s: GameState, now: number, rng: Rng) {
  s.turnIndex++;
  s.lastDraw = null;
  startTurn(s, now, rng);
}

/** 시간 경과 처리 (교사 화면에서 주기적으로 호출) */
export function tick(prev: GameState, now: number, rng: Rng): GameState {
  if (prev.paused || prev.phase === 'lobby' || prev.phase === 'finished') return prev;
  switch (prev.phase) {
    case 'quiz':
      if (prev.deadline !== null && now >= prev.deadline) return submitAnswer(prev, null, null, now);
      return prev;
    case 'quizReveal':
      if (prev.phaseUntil !== null && now >= prev.phaseUntil) {
        const s = clone(prev);
        toDrawing(s, now);
        return s;
      }
      return prev;
    case 'drawing':
      if (prev.deadline !== null && now >= prev.deadline && canAct(prev, now)) {
        const t = prev.turn!;
        // 무응답: 첫 꺼내기 전이거나 루비 효과 중이면 자동 꺼내기, 그 외에는 자동 멈추기
        return t.hand.length === 0 || t.forced ? draw(prev, now, rng) : stop(prev, now);
      }
      return prev;
    case 'turnEnd':
      if (prev.phaseUntil !== null && now >= prev.phaseUntil) {
        const s = clone(prev);
        s.hostNow = now;
        nextTurn(s, now, rng);
        return s;
      }
      return prev;
  }
  return prev;
}

// ───────────────────────── 교사 조작 ─────────────────────────
export function pause(prev: GameState, now: number): GameState {
  if (prev.paused || prev.phase === 'lobby' || prev.phase === 'finished') return prev;
  const s = clone(prev);
  s.paused = true;
  s.pausedAt = now;
  return s;
}

export function resume(prev: GameState, now: number): GameState {
  if (!prev.paused) return prev;
  const s = clone(prev);
  const d = now - (s.pausedAt ?? now);
  if (s.deadline !== null) s.deadline += d;
  if (s.revealUntil !== null) s.revealUntil += d;
  if (s.phaseUntil !== null) s.phaseUntil += d;
  s.paused = false;
  s.pausedAt = null;
  return s;
}

export function extend(prev: GameState, ms: number): GameState {
  if (prev.deadline === null || (prev.phase !== 'quiz' && prev.phase !== 'drawing')) return prev;
  const s = clone(prev);
  s.deadline! += ms;
  return s;
}

/** 넘기기: 문제→시간초과 처리, 정답공개/차례종료 화면→바로 다음 */
export function skip(prev: GameState, now: number, rng: Rng): GameState {
  if (prev.paused) return prev;
  if (prev.phase === 'quiz') return submitAnswer(prev, null, null, now);
  if (prev.phase === 'quizReveal' || prev.phase === 'turnEnd') {
    const s = clone(prev);
    s.phaseUntil = now;
    return tick(s, now, rng);
  }
  return prev;
}

export function endGameNow(prev: GameState): GameState {
  if (prev.phase === 'finished' || prev.phase === 'lobby') return prev;
  const s = clone(prev);
  // 진행 중이던 손패는 보관하지 않고 종료
  if (s.turn) s.trash += s.turn.hand.length;
  finish(s);
  return s;
}

// ───────────────────────── 표시용 계산 ─────────────────────────
export const mercuryChance = (bag: Counts) => {
  const T = bagTotal(bag);
  return { m: bag.M, total: T, p: T ? bag.M / T : 0 };
};

/** 이 모둠의 다음 차례까지 남은 차례 수 (없으면 null) */
export function turnsUntil(s: GameState, teamId: number): number | null {
  for (let i = s.turnIndex; i < s.order.length; i++) {
    if (s.order[i] === teamId) {
      if (i === s.turnIndex && s.turn?.teamId === teamId && s.phase !== 'turnEnd') return 0;
      if (i === s.turnIndex) continue;
      return i - s.turnIndex;
    }
  }
  return null;
}
