// ───────────────────────── 보석 정의 ─────────────────────────
export type Gem = 'D' | 'R' | 'S' | 'P' | 'G' | 'E' | 'M';
export type Collectible = Exclude<Gem, 'M'>;
export type Counts = Record<Gem, number>;

export const GEM_ORDER: Gem[] = ['D', 'R', 'S', 'P', 'G', 'E', 'M'];
export const COLLECTIBLES: Collectible[] = ['D', 'R', 'S', 'P', 'G', 'E'];

export interface GemInfo {
  name: string;
  points: number;
  /** 100개당 개수 (= 비율 %) */
  per100: number;
  color: string;
  ability: string;
}

export const GEM_INFO: Record<Gem, GemInfo> = {
  D: { name: '다이아몬드', points: 2, per100: 27, color: '#bfefff', ability: '특수능력 없음' },
  R: { name: '루비', points: 3, per100: 25, color: '#ff4d6d', ability: '꺼내면 다음 꺼내기 강제' },
  S: { name: '사파이어', points: 4, per100: 10, color: '#4d8dff', ability: '2번째를 꺼내면 가져가고 자동 종료' },
  P: { name: '진주', points: 1, per100: 20, color: '#f4efe6', ability: '금고 진주 5개마다 +10점' },
  G: { name: '황금', points: 8, per100: 5, color: '#ffc93c', ability: '특수능력 없음' },
  E: { name: '에메랄드', points: 1, per100: 5, color: '#2ee59d', ability: '바로 다음 수은을 막음' },
  M: { name: '수은', points: 0, per100: 8, color: '#b8c0cc', ability: '손에 든 보석을 모두 버림' },
};

export const QUIZ_POINTS = 3;
export const PEARL_SET = 5;
export const PEARL_BONUS = 10;

// ───────────────────────── 배지 ─────────────────────────
export type BadgeId =
  | 'genius' | 'pearl' | 'combo' | 'goldhand' | 'shield' | 'brave' | 'rebel' | 'careful' | 'unlucky';

export const BADGES: Record<BadgeId, { icon: string; name: string; desc: string }> = {
  genius: { icon: '🧠', name: '확률 천재', desc: '확률 문제 2개 모두 정답' },
  pearl: { icon: '⚪', name: '진주 수집가', desc: '금고에 진주 10개' },
  combo: { icon: '💙', name: '사파이어 콤보', desc: '한 차례에 사파이어 2개' },
  goldhand: { icon: '🟡', name: '황금손', desc: '한 차례에 황금 2개 이상 보관' },
  shield: { icon: '🛡️', name: '철벽 방어', desc: '에메랄드로 수은을 막음' },
  brave: { icon: '🦁', name: '강심장', desc: '한 차례에 8개 이상 꺼내고 보관 성공' },
  rebel: { icon: '✋', name: '민심 역행', desc: '손바닥 3개 이상을 받고도 계속해서 성공' },
  careful: { icon: '🐢', name: '신중한 전략가', desc: '두 차례 모두 수은 없이 보관' },
  unlucky: { icon: '💀', name: '불운의 아이콘', desc: '수은으로 한 번에 15점 이상 잃음' },
};

// ───────────────────────── 상태 ─────────────────────────
export interface Team {
  id: number; // 1부터
  name: string;
  vault: Counts; // M은 항상 0
  quizCorrect: number;
  quizAnswered: number;
  turnsPlayed: number;
  busts: number;
  badges: BadgeId[];
  ownerId: string | null; // 이 모둠을 조종하는 기기(cid)
  online: boolean;
}

export type QuizKind = 'single' | 'or' | 'not' | 'seq';
/** 풀이 표시용: 문자열 또는 분수 */
export type Token = string | { n: number; d: number };

export interface Quiz {
  kind: QuizKind;
  text: string;
  num: number; // 약분 전 정답
  den: number;
  explain: Token[];
}

export interface QuizResult {
  num: number | null;
  den: number | null;
  correct: boolean;
  timeout: boolean;
}

export type DrawKind = 'normal' | 'ruby' | 'shieldOn' | 'blocked' | 'bust' | 'combo';

export interface DrawEvent {
  seq: number;
  teamId: number;
  gem: Gem;
  kind: DrawKind;
  lost: number;
}

export type OutcomeType = 'bank' | 'combo' | 'bust' | 'empty';
export interface Outcome {
  type: OutcomeType;
  gained: number; // 보관으로 얻은 점수(진주 보너스 증가 포함)
  lost: number;
  gems: Collectible[];
  bonus: number; // 이번 보관으로 생긴 진주 보너스
}

export interface TurnState {
  teamId: number;
  round: 1 | 2;
  hand: Collectible[];
  drawn: Gem[]; // 이번 차례에 꺼낸 순서 (막힌 수은 포함)
  shield: boolean;
  sapphires: number;
  forced: boolean;
  draws: number;
  greedNow: number[]; // 현재 결정 시점에 손바닥을 누른 모둠
  greedTotal: number;
  defiedGreed: boolean;
  quizResult: QuizResult | null;
  outcome: Outcome | null;
}

export type Phase = 'lobby' | 'quiz' | 'quizReveal' | 'drawing' | 'turnEnd' | 'finished';

export interface Settings {
  quizSec: number;
  decideSec: number;
  revealMs: number;
  quizRevealMs: number;
  turnEndMs: number;
}

export interface Highlights {
  bestBank: { teamId: number; points: number } | null;
  worstBust: { teamId: number; lost: number } | null;
  mostGreed: { teamId: number; count: number } | null;
}

export interface BadgeEvent {
  teamId: number;
  badge: BadgeId;
  at: number;
}

export interface GameState {
  v: number;
  room: string;
  phase: Phase;
  paused: boolean;
  pausedAt: number | null;
  settings: Settings;
  teams: Team[];
  order: number[]; // 모둠 id 순서 (2회차 역순 포함)
  turnIndex: number;
  bag: Counts;
  initialBag: Counts;
  trash: number; // 쓰레기통으로 간 보석 수 (수은 포함)
  quiz: Quiz | null;
  turn: TurnState | null;
  lastDraw: DrawEvent | null;
  drawSeq: number;
  deadline: number | null; // 교사 화면 시계 기준(ms)
  revealUntil: number | null; // 이 시각까지 다음 꺼내기 잠금(연출)
  phaseUntil: number | null; // quizReveal/turnEnd 자동 진행 시각
  hostNow: number;
  timeline: string; // 꺼낼 때마다 '1'(수은) / '0'
  highlights: Highlights;
  badgeFeed: BadgeEvent[];
}

// ───────────────────────── 통신 메시지 ─────────────────────────
export type ClientAction =
  | { t: 'join'; teamId: number; cid: string }
  | { t: 'ping'; teamId: number; cid: string }
  | { t: 'answer'; teamId: number; cid: string; num: number; den: number; turnIndex: number }
  | { t: 'draw'; teamId: number; cid: string; seq: number }
  | { t: 'stop'; teamId: number; cid: string; seq: number }
  | { t: 'greed'; teamId: number; cid: string; seq: number };

export const TEAM_COLORS = [
  '#ff6b6b', '#ffa94d', '#ffd43b', '#94d82d', '#38d9a9', '#3bc9db', '#4dabf7', '#748ffc',
  '#b197fc', '#f783ac', '#e599f7', '#ffc078', '#a9e34b', '#63e6be', '#91a7ff',
];
export const teamColor = (id: number) => TEAM_COLORS[(id - 1) % TEAM_COLORS.length];
