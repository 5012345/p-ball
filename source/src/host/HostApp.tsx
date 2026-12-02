import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  bagTotal, canAct, canStop, createGame, draw, endGameNow, extend, getTeam, gemPoints, greed, joinTeam, pause,
  pearlBonus, ranking, resume, roundOf, setOnline, skip, startGame, stop, submitAnswer, teamScore, tick, type Rng,
} from '../engine';
import { qrSvg } from '../lib/qr';
import { audio } from '../sound';
import { connectHost, mode, verifyTeacher, type HostTransport } from '../transport';
import {
  BADGES, COLLECTIBLES, GEM_INFO, GEM_ORDER, QUIZ_POINTS, teamColor,
  type ClientAction, type GameState, type Settings,
} from '../types';
import {
  Answer, BadgeChip, Countdown, Frac, GemIcon, MercuryGauge, TeamTag, Tokens, useNow,
} from '../ui/common';
import { DrawReveal, EventBanner, HandTray, OutcomeCard } from '../ui/stage';

const SAVE_KEY = 'gembag-host-save';
const ONLINE_MS = 45_000;

export const rng: Rng = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
};

const isFast = () => /[?&]fast\b/.test(location.hash) || new URLSearchParams(location.search).has('fast');

export function joinUrl(room: string) {
  return `${location.origin}${location.pathname}${location.search}#/play/${room}`;
}

function loadSaved(): GameState | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') as GameState | null;
    return s && s.phase !== 'finished' && Array.isArray(s.teams) ? s : null;
  } catch {
    return null;
  }
}

// ═════════════════════════ 교사 비밀번호 잠금 ═════════════════════════
const UNLOCK_KEY = 'gembag-teacher-ok';

export function HostApp() {
  const [ok, setOk] = useState(() => mode() === 'local' || sessionStorage.getItem(UNLOCK_KEY) === '1');
  if (!ok) return <TeacherGate onOk={() => { sessionStorage.setItem(UNLOCK_KEY, '1'); setOk(true); }} />;
  return <HostMain />;
}

function TeacherGate({ onOk }: { onOk: () => void }) {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const now = useNow(0, 500);
  const waiting = now < waitUntil;
  const submit = async () => {
    if (!pw || busy || waiting) return;
    setBusy(true);
    setMsg('');
    const r = await verifyTeacher(pw);
    setBusy(false);
    if (r === 'ok') return onOk();
    setPw('');
    if (r === 'error') return setMsg('Firebase에 연결하지 못했습니다. 인터넷 연결과 firebase-config.js 설정을 확인해 주세요.');
    const f = fails + 1;
    setFails(f);
    if (f % 5 === 0) setWaitUntil(Date.now() + 30_000);
    setMsg('비밀번호가 맞지 않아요.');
  };
  return (
    <main className="screen tablet center gate">
      <div className="card gate-card">
        <div className="gate-lock">🔒</div>
        <h1>선생님 화면</h1>
        <p className="hint">중계 화면을 열려면 선생님 비밀번호를 입력하세요.</p>
        <input
          type="password" inputMode="numeric" autoComplete="off" aria-label="선생님 비밀번호" value={pw} autoFocus
          disabled={busy || waiting} onChange={(e: any) => setPw(e.target.value.slice(0, 32))}
          onKeyDown={(e: any) => e.key === 'Enter' && submit()}
        />
        <button className="btn btn-gold btn-xl" disabled={!pw || busy || waiting} onClick={submit}>
          {busy ? '확인 중…' : waiting ? `${Math.ceil((waitUntil - now) / 1000)}초 후 다시 시도` : '열기'}
        </button>
        {msg && <p className="error" role="alert">{msg}</p>}
        <a className="hint" href="#/">← 처음 화면</a>
      </div>
    </main>
  );
}

// ═════════════════════════ 교사 화면 컨트롤러 ═════════════════════════
function HostMain() {
  useEffect(() => audio.enable(), []); // 소리는 교사 화면에서만
  const [g, setG] = useState<GameState | null>(null);
  const ref = useRef<GameState | null>(null);
  const tp = useRef<HostTransport | null>(null);
  const seen = useRef(new Map<number, { cid: string; at: number }>());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const commit = useCallback((next: GameState | null) => {
    const cur = ref.current;
    if (!next || next === cur) return;
    next.v = (cur?.v ?? 0) + 1;
    next.hostNow = Date.now();
    ref.current = next;
    (window as unknown as { __gembag?: GameState }).__gembag = next; // 자동 테스트·문제 해결용
    setG(next);
    tp.current?.publish(next);
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(next));
    } catch {
      /* 저장 공간 부족 등은 무시 */
    }
  }, []);

  const apply = useCallback(
    (fn: (s: GameState) => GameState) => {
      if (ref.current) commit(fn(ref.current));
    },
    [commit],
  );

  // 태블릿 요청 처리
  const handleAction = useCallback(
    (a: ClientAction) => {
      const s = ref.current;
      if (!s || !a || typeof a.teamId !== 'number') return;
      const now = Date.now();
      const team = s.teams.find((t) => t.id === a.teamId);
      if (!team) return;
      if (a.t === 'join') {
        seen.current.set(a.teamId, { cid: a.cid, at: now });
        apply((x) => joinTeam(x, a.teamId, a.cid));
        return;
      }
      if (team.ownerId !== a.cid) return; // 다른 기기가 차지한 모둠
      seen.current.set(a.teamId, { cid: a.cid, at: now });
      if (a.t === 'ping') {
        if (!team.online) apply((x) => joinTeam(x, a.teamId, a.cid));
        return;
      }
      const isActive = s.turn?.teamId === a.teamId;
      switch (a.t) {
        case 'answer':
          if (isActive && a.turnIndex === s.turnIndex) apply((x) => submitAnswerSafe(x, a.num, a.den, now));
          break;
        case 'draw':
          if (isActive && a.seq === s.drawSeq) apply((x) => draw(x, now, rng));
          break;
        case 'stop':
          if (isActive && a.seq === s.drawSeq) apply((x) => stop(x, now));
          break;
        case 'greed':
          if (!isActive && a.seq === s.drawSeq) apply((x) => greedSafe(x, a.teamId, now));
          break;
      }
    },
    [apply],
  );

  // 시간 진행 + 접속 상태
  useEffect(() => {
    if (!g) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      apply((x) => {
        let y = tick(x, now, rng);
        const online = new Set<number>();
        for (const t of y.teams) {
          const s = seen.current.get(t.id);
          if (s && t.ownerId === s.cid && now - s.at < ONLINE_MS) online.add(t.id);
        }
        y = setOnline(y, online);
        return y;
      });
    }, 250);
    return () => clearInterval(id);
  }, [!!g, apply]);

  useHostSounds(g);

  async function open(state: GameState) {
    setBusy(true);
    setErr('');
    try {
      let room = state.room;
      let t: HostTransport | null = null;
      for (let i = 0; i < 6 && !t; i++) {
        t = await connectHost(room);
        if (!t) {
          room = randomRoom();
          state = { ...state, room };
        }
      }
      if (!t) throw new Error('방 코드를 만들 수 없습니다.');
      tp.current?.close();
      tp.current = t;
      t.onAction((a) => handleActionRef.current(a));
      ref.current = null;
      commit(state);
    } catch (e) {
      console.error(e);
      setErr(
        mode() === 'firebase'
          ? 'Firebase에 연결하지 못했습니다. firebase-config.js 설정, 익명 로그인 사용 설정, 데이터베이스 규칙을 확인해 주세요.'
          : `연결 오류: ${String(e)}`,
      );
    } finally {
      setBusy(false);
    }
  }
  const handleActionRef = useRef(handleAction);
  handleActionRef.current = handleAction;

  const newGame = (teams: number, settings: Partial<Settings>) => {
    const fast = isFast() ? { revealMs: 300, quizRevealMs: 600, turnEndMs: 600 } : {};
    void open(createGame(randomRoom(), teams, { ...settings, ...fast }));
  };

  const resumeSaved = (saved: GameState) => {
    void open(pause(saved, Date.now()));
  };

  const reset = () => {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      /* 무시 */
    }
    tp.current?.close();
    tp.current = null;
    ref.current = null;
    seen.current.clear();
    setG(null);
  };

  if (!g) return <Setup busy={busy} err={err} onCreate={newGame} onResume={resumeSaved} />;
  if (g.phase === 'lobby') return <Lobby s={g} onStart={() => apply((x) => startGame(x, Date.now(), rng))} onBack={reset} />;
  if (g.phase === 'finished') return <Results s={g} onNew={reset} />;
  return <Board s={g} apply={apply} />;
}

const randomRoom = () => String(1000 + Math.floor(rng() * 9000));

const submitAnswerSafe = (s: GameState, n: number, d: number, now: number) =>
  Number.isFinite(n) && Number.isFinite(d) ? submitAnswer(s, Math.floor(n), Math.floor(d), now) : s;
const greedSafe = (s: GameState, from: number, now: number) => greed(s, from, now);

// ═════════════════════════ 소리 (교사 화면 전용) ═════════════════════════
/** 보석이 화면에 나타나는 시점(CSS 연출의 gemPop 지연 0.7초와 맞춤) */
const REVEAL_AT = 720;

function useHostSounds(g: GameState | null) {
  const last = useRef({ seq: -1, phase: '', badges: -1, greed: 0 });
  useEffect(() => {
    if (!g) return;
    const L = last.current;
    const first = L.seq === -1; // 이어하기로 열었을 때 지난 소리를 다시 내지 않음
    const later = (ms: number, f: () => void) => window.setTimeout(f, ms);
    const ld = g.lastDraw;
    if (!first && ld && ld.seq !== L.seq) {
      // 꺼내기: 주머니가 흔들리는 동안 두구두구 → 정체 공개
      audio.duck();
      audio.play('drumroll');
      later(REVEAL_AT, () => {
        if (ld.kind === 'bust') audio.play('collapse');
        else if (ld.kind === 'blocked') audio.play('blocked');
        else audio.play('tada', ld.gem);
      });
      if (ld.kind === 'ruby') later(REVEAL_AT + 650, () => audio.play('ruby'));
      if (ld.kind === 'shieldOn') later(REVEAL_AT + 650, () => audio.play('shieldOn'));
      if (ld.kind === 'combo') {
        later(REVEAL_AT + 600, () => audio.play('combo'));
        later(REVEAL_AT + 1100, () => audio.play('register'));
      }
    }
    if (!first && g.phase !== L.phase) {
      if (g.phase === 'quizReveal') audio.play(g.turn?.quizResult?.correct ? 'correct' : 'wrong');
      // 멈추기로 보관: 금전등록기 '철컥 띠링' (사파이어 콤보는 위에서 공개 뒤에 재생)
      if (g.phase === 'turnEnd' && g.turn?.outcome?.type === 'bank') audio.play('register');
      if (g.phase === 'finished') audio.play('fanfare');
    }
    const greedNow = g.turn?.greedNow.length ?? 0;
    if (!first && greedNow > L.greed) audio.play('greed');
    if (!first && g.badgeFeed.length > L.badges && g.badgeFeed.length > 0) later(g.settings.revealMs + 300, () => audio.play('badge'));
    last.current = { seq: ld?.seq ?? 0, phase: g.phase, badges: g.badgeFeed.length, greed: greedNow };
  }, [g?.v]);
}

/** 배경음·효과음 켜기/끄기 */
function SoundToggles({ small = true }: { small?: boolean }) {
  const [, force] = useState(0);
  const cls = `btn ${small ? 'btn-sm' : ''}`;
  return (
    <>
      <button className={`${cls} ${audio.musicOn ? '' : 'off'}`} onClick={() => { audio.setMusic(!audio.musicOn); force((x) => x + 1); }}>
        {audio.musicOn ? '🎵 배경음 켜짐' : '🎵 배경음 꺼짐'}
      </button>
      <button className={`${cls} ${audio.sfxOn ? '' : 'off'}`} onClick={() => { audio.setSfx(!audio.sfxOn); force((x) => x + 1); }}>
        {audio.sfxOn ? '🔊 효과음 켜짐' : '🔇 효과음 꺼짐'}
      </button>
    </>
  );
}

// ═════════════════════════ 1. 설정 화면 ═════════════════════════
function Setup({
  busy, err, onCreate, onResume,
}: { busy: boolean; err: string; onCreate: (n: number, s: Partial<Settings>) => void; onResume: (s: GameState) => void }) {
  const [teams, setTeams] = useState(6);
  const [quizSec, setQuizSec] = useState(60);
  const [decideSec, setDecideSec] = useState(30);
  const saved = useMemo(loadSaved, []);
  const bag = teams <= 5 ? 100 : teams <= 10 ? 200 : 300;
  return (
    <main className="screen setup">
      <header className="setup-head">
        <h1>
          <span className="title-gems">
            <GemIcon g="D" size={56} />
            <GemIcon g="R" size={56} />
            <GemIcon g="G" size={56} />
          </span>
          보석 주머니
        </h1>
        <p className="lead">주머니에서 보석을 꺼내 점수를 모으세요. 하지만 수은이 나오면… 모두 잃습니다!</p>
      </header>

      {saved && (
        <div className="card resume-card">
          <div>
            <b>진행 중인 게임이 있어요</b> (방 {saved.room}, {saved.teams.length}모둠, {saved.turnIndex + 1}/{saved.order.length}번째 차례)
          </div>
          <button className="btn btn-gold" disabled={busy} onClick={() => onResume(saved)}>
            이어하기
          </button>
        </div>
      )}

      <div className="setup-grid">
        <section className="card">
          <h2>모둠 수</h2>
          <div className="stepper">
            <button className="btn btn-round" aria-label="모둠 수 줄이기" onClick={() => setTeams(Math.max(2, teams - 1))}>
              −
            </button>
            <b className="stepper-value">{teams}</b>
            <button className="btn btn-round" aria-label="모둠 수 늘리기" onClick={() => setTeams(Math.min(15, teams + 1))}>
              +
            </button>
          </div>
          <p className="hint">태블릿 1대 = 1모둠 (2~15모둠)</p>
          <p className="hint">
            주머니 보석 <b>{bag}개</b> · 총 {teams * 2}차례 (1회차 정방향, 2회차 역방향)
          </p>
        </section>

        <section className="card">
          <h2>제한 시간</h2>
          <label className="field">
            <span>확률 문제</span>
            <select value={quizSec} onChange={(e: any) => setQuizSec(Number(e.target.value))}>
              {[30, 45, 60, 90, 120].map((v) => (
                <option key={v} value={v}>
                  {v}초
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>꺼내기/멈추기 결정</span>
            <select value={decideSec} onChange={(e: any) => setDecideSec(Number(e.target.value))}>
              {[15, 20, 30, 45, 60].map((v) => (
                <option key={v} value={v}>
                  {v}초
                </option>
              ))}
            </select>
          </label>
          <p className="hint">시간이 지나면 자동으로 멈춥니다 (첫 보석 전·루비 효과 중에는 자동으로 꺼냄).</p>
        </section>

        <section className="card rules-mini">
          <h2>보석</h2>
          <ul>
            {GEM_ORDER.map((g) => (
              <li key={g}>
                <GemIcon g={g} size={30} />
                <b>{GEM_INFO[g].name}</b>
                <span className="pts">{g === 'M' ? '—' : `${GEM_INFO[g].points}점`}</span>
                <span className="pct">{GEM_INFO[g].per100}%</span>
                <small>{GEM_INFO[g].ability}</small>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="setup-actions">
        <span className={`mode-pill ${mode()}`}>
          {mode() === 'firebase' ? '🌐 Firebase 연결 모드' : '🧪 로컬 테스트 모드 (이 브라우저의 탭끼리만 연결)'}
        </span>
        <button className="btn btn-gold btn-xl" disabled={busy} onClick={() => onCreate(teams, { quizSec, decideSec })}>
          {busy ? '연결 중…' : '방 만들기'}
        </button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </main>
  );
}

// ═════════════════════════ 2. 대기실 ═════════════════════════
function Lobby({ s, onStart, onBack }: { s: GameState; onStart: () => void; onBack: () => void }) {
  const url = joinUrl(s.room);
  const svg = useMemo(() => qrSvg(url, '참가 QR 코드'), [url]);
  const joined = s.teams.filter((t) => t.ownerId).length;
  return (
    <main className="screen lobby">
      <section className="lobby-qr card">
        <h2>태블릿으로 QR을 찍어 참가하세요</h2>
        <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="room-code">
          방 번호 <b>{s.room}</b>
        </div>
        <a className="join-url" href={url} target="_blank" rel="noreferrer">
          {url}
        </a>
        {mode() === 'local' && <p className="hint">로컬 테스트 모드: 위 주소를 같은 브라우저의 새 탭에서 열면 태블릿처럼 참가할 수 있어요.</p>}
      </section>
      <section className="lobby-teams card">
        <h2>
          접속한 모둠 <b>{joined}</b> / {s.teams.length}
        </h2>
        <div className="team-grid">
          {s.teams.map((t) => (
            <div key={t.id} className={`team-slot ${t.ownerId ? 'joined' : ''}`} style={{ '--tc': teamColor(t.id) } as Record<string, string>}>
              <span className="slot-num">{t.id}</span>
              <span>{t.name}</span>
              <small>{t.ownerId ? (t.online ? '접속 완료' : '연결 확인 중') : '대기 중'}</small>
            </div>
          ))}
        </div>
        <p className="hint">접속하지 않은 모둠도 시작할 수 있어요. 그 모둠의 차례는 선생님이 대리로 진행하면 됩니다.</p>
        <div className="lobby-sound">
          <span className="hint">소리는 전자칠판에서만 나옵니다</span>
          <SoundToggles />
        </div>
        <div className="lobby-actions">
          <button className="btn btn-ghost" onClick={onBack}>
            ← 설정으로
          </button>
          <button className="btn btn-gold btn-xl" onClick={onStart}>
            게임 시작
          </button>
        </div>
      </section>
    </main>
  );
}

// ═════════════════════════ 3. 중계 화면 ═════════════════════════
function Board({ s, apply }: { s: GameState; apply: (fn: (x: GameState) => GameState) => void }) {
  const now = useNow(0, 200);
  const turn = s.turn!;
  const team = getTeam(s, turn.teamId);
  const round = roundOf(s);
  const roundIdx = round === 1 ? s.turnIndex + 1 : s.turnIndex - s.teams.length + 1;
  return (
    <main className={`screen board phase-${s.phase}`}>
      <header className="board-top">
        <div className="brand">
          <GemIcon g="D" size={34} /> 보석 주머니
          <span className="room-chip">방 {s.room}</span>
        </div>
        <div className="round-info">
          <b>{round}회차</b> {roundIdx}/{s.teams.length}
          <small>{round === 1 ? '정방향' : '역방향'}</small>
        </div>
        <MercuryGauge s={s} />
      </header>

      <aside className="board-left card">
        <BagPanel s={s} />
      </aside>

      <section className="board-center">
        <div className="turn-banner" style={{ '--tc': teamColor(team.id) } as Record<string, string>}>
          <TeamTag team={team} big />
          <span>차례</span>
          {!team.online && <span className="offline-chip">태블릿 미접속 · 선생님 대리 진행</span>}
        </div>
        {(s.phase === 'quiz' || s.phase === 'quizReveal') && <QuizPanel s={s} now={now} />}
        {(s.phase === 'drawing' || s.phase === 'turnEnd') && <DrawPanel s={s} now={now} />}
      </section>

      <aside className="board-right card">
        <Leaderboard s={s} />
      </aside>

      <GreedCorner s={s} />
      <BadgeToasts s={s} now={now} />
      {s.paused && (
        <div className="pause-overlay">
          <div>⏸ 일시정지</div>
          <button className="btn btn-gold btn-xl" onClick={() => apply((x) => resume(x, Date.now()))}>
            ▶ 계속하기
          </button>
        </div>
      )}
      <Controls s={s} now={now} apply={apply} />
    </main>
  );
}

function BagPanel({ s }: { s: GameState }) {
  const total = bagTotal(s.bag);
  return (
    <div className="bag-panel">
      <h3>주머니 속 보석</h3>
      <ul>
        {GEM_ORDER.map((g) => (
          <li key={g} className={g === 'M' ? 'merc' : ''}>
            <GemIcon g={g} size={36} />
            <span className="bp-name">
              {GEM_INFO[g].name}
              <small>{g === 'M' ? '수집 불가' : `${GEM_INFO[g].points}점`}</small>
            </span>
            <b className="bp-count">{s.bag[g]}</b>
          </li>
        ))}
      </ul>
      <div className="bp-total">
        합계 <b>{total}</b>개
      </div>
      <div className="bp-trash">🗑️ 쓰레기통 {s.trash}개</div>
    </div>
  );
}

function QuizPanel({ s, now }: { s: GameState; now: number }) {
  const q = s.quiz!;
  const r = s.turn?.quizResult;
  const reveal = s.phase === 'quizReveal' && r;
  return (
    <div className="quiz-panel card">
      <div className="quiz-tag">
        🎲 확률 문제 <span className="quiz-pts">정답 +{QUIZ_POINTS}점</span>
      </div>
      <p className="quiz-text">{q.text}</p>
      <p className="hint">분수로 답하기 · 약분하지 않아도 정답 · 왼쪽 '주머니 속 보석'을 보고 계산하세요</p>
      {!reveal && (
        <>
          <Countdown until={s.deadline} total={s.settings.quizSec * 1000} now={now} />
          <p className="quiz-wait">✏️ 차례 모둠이 답을 입력하고 있어요 · 다른 모둠도 태블릿에서 함께 풀어 보세요</p>
        </>
      )}
      {reveal && (
        <div className={`quiz-result ${r!.correct ? 'ok' : 'no'}`}>
          <div className="stamp">{r!.correct ? '⭕ 정답! +3점' : r!.timeout ? '⏰ 시간 초과' : '❌ 아쉬워요'}</div>
          <div className="quiz-answer-row">
            {!r!.timeout && r!.num !== null && (
              <span className="submitted">
                제출한 답 <Frac n={r!.num} d={r!.den!} />
              </span>
            )}
            <span className="correct-ans">
              정답 <Answer num={q.num} den={q.den} big />
            </span>
          </div>
          <div className="explain">
            <b>풀이</b> <Tokens tokens={q.explain} />
          </div>
        </div>
      )}
    </div>
  );
}

function DrawPanel({ s, now }: { s: GameState; now: number }) {
  const t = s.turn!;
  const locked = s.revealUntil !== null && now < s.revealUntil;
  return (
    <div className="draw-panel">
      <div className="draw-stage">
        <DrawReveal s={s} size={190} />
        <EventBanner s={s} />
      </div>
      <HandTray s={s} size={48} />
      {s.phase === 'drawing' && (
        <div className="decide-row">
          {t.draws === 0 ? (
            <span className="decide-msg">첫 보석을 꺼내 주세요</span>
          ) : t.forced ? (
            <span className="decide-msg ruby-msg">🔥 루비 효과! 한 번 더 꺼내야 합니다</span>
          ) : locked ? (
            <span className="decide-msg">…</span>
          ) : (
            <span className="decide-msg">계속 꺼낼까? 멈출까?</span>
          )}
          {!locked && <Countdown until={s.deadline} total={s.settings.decideSec * 1000} now={now} label="결정" />}
        </div>
      )}
      <OutcomeCard s={s} />
    </div>
  );
}

function Leaderboard({ s }: { s: GameState }) {
  const rows = ranking(s.teams);
  const active = s.turn?.teamId;
  return (
    <div className="leader">
      <h3>순위</h3>
      <ol>
        {rows.map((r) => (
          <li key={r.team.id} className={`${r.team.id === active ? 'active' : ''}`} style={{ '--tc': teamColor(r.team.id) } as Record<string, string>}>
            <span className="lb-rank">{r.rank}</span>
            <span className="lb-name">
              <span className={`online-dot ${r.team.online ? 'on' : ''}`} title={r.team.online ? '접속 중' : '미접속'} />
              {r.team.name}
              {r.team.id === active && <span className="lb-now">▶</span>}
            </span>
            <span className="lb-pearl" title="금고 진주 (5개마다 +10점)">
              ⚪{r.team.vault.P % 5}/5
            </span>
            <span className="lb-badges">{r.team.badges.map((b) => BADGES[b].icon).join('')}</span>
            <b className="lb-score">{r.score}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}

function GreedCorner({ s }: { s: GameState }) {
  const t = s.turn;
  const n = t?.greedNow.length ?? 0;
  if (!t || s.phase !== 'drawing' || n === 0) return null;
  return (
    <div key={`greed-${n}`} className="greed-corner" role="status" aria-label={`욕심쟁이 ${n}개`}>
      <span className="greed-hand">✋</span>
      <span className="greed-count">×{n}</span>
      <span className="greed-label">욕심쟁이!</span>
    </div>
  );
}

function BadgeToasts({ s, now }: { s: GameState; now: number }) {
  const show = s.badgeFeed.filter((b) => now - b.at < s.settings.revealMs + 5000 && now - b.at > s.settings.revealMs * 0.9);
  if (!show.length) return null;
  return (
    <div className="toasts">
      {show.map((b) => (
        <div key={`${b.teamId}-${b.badge}`} className="toast">
          <span className="toast-icon">{BADGES[b.badge].icon}</span>
          <div>
            <b>{getTeam(s, b.teamId).name}</b> 배지 획득!
            <div>
              {BADGES[b.badge].name} <small>{BADGES[b.badge].desc}</small>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Controls({ s, now, apply }: { s: GameState; now: number; apply: (fn: (x: GameState) => GameState) => void }) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  useEffect(() => {
    if (!confirmEnd) return;
    const id = window.setTimeout(() => setConfirmEnd(false), 3000);
    return () => clearTimeout(id);
  }, [confirmEnd]);
  const canD = canAct(s, now);
  const canS = canStop(s, now);
  return (
    <footer className="controls" aria-label="선생님 조작">
      <span className="ctl-label">선생님</span>
      {s.paused ? (
        <button className="btn btn-sm" onClick={() => apply((x) => resume(x, Date.now()))}>▶ 재개</button>
      ) : (
        <button className="btn btn-sm" onClick={() => apply((x) => pause(x, Date.now()))}>⏸ 일시정지</button>
      )}
      <button className="btn btn-sm" disabled={!(s.phase === 'quiz' || s.phase === 'drawing') || s.paused} onClick={() => apply((x) => extend(x, 30_000))}>
        ⏱ +30초
      </button>
      <span className="ctl-sep" />
      <span className="ctl-label">대리 진행</span>
      <button className="btn btn-sm btn-gold" disabled={!canD} onClick={() => apply((x) => draw(x, Date.now(), rng))}>
        꺼내기
      </button>
      <button className="btn btn-sm" disabled={!canS} onClick={() => apply((x) => stop(x, Date.now()))}>
        멈추기
      </button>
      <button
        className="btn btn-sm"
        disabled={s.paused || !(s.phase === 'quiz' || s.phase === 'quizReveal' || s.phase === 'turnEnd')}
        onClick={() => apply((x) => skip(x, Date.now(), rng))}
        title="문제: 시간 초과 처리 / 정답·결과 화면: 바로 다음으로"
      >
        ⏭ 넘기기
      </button>
      <span className="ctl-sep" />
      <SoundToggles />
      <button className="btn btn-sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}>
        ⛶ 전체화면
      </button>
      <button
        className={`btn btn-sm ${confirmEnd ? 'btn-danger' : ''}`}
        onClick={() => (confirmEnd ? apply(endGameNow) : setConfirmEnd(true))}
      >
        {confirmEnd ? '정말 종료? 한 번 더 누르기' : '🏁 게임 종료'}
      </button>
    </footer>
  );
}

// ═════════════════════════ 4. 결과 화면 ═════════════════════════
function Results({ s, onNew }: { s: GameState; onNew: () => void }) {
  const rows = ranking(s.teams);
  const podium = [2, 1, 3].map((rank) => rows.filter((r) => r.rank === rank));
  const draws = s.timeline.length;
  const merc = [...s.timeline].filter((c) => c === '1').length;
  const theory = s.initialBag.M / bagTotal(s.initialBag);
  const h = s.highlights;
  return (
    <main className="screen results">
      <h1 className="results-title">🏆 최종 결과</h1>
      <section className="podium">
        {podium.map((group, i) => (
          <div key={i} className={`podium-col p${[2, 1, 3][i]}`}>
            {group.map((r) => (
              <div key={r.team.id} className="podium-team">
                <TeamTag team={r.team} big />
                <b>{r.score}점</b>
              </div>
            ))}
            <div className="podium-block">{group.length ? `${[2, 1, 3][i]}위` : ''}</div>
          </div>
        ))}
      </section>

      <section className="results-grid">
        <div className="card table-card">
          <h2>모둠별 점수</h2>
          <table className="score-table">
            <thead>
              <tr>
                <th>순위</th>
                <th>모둠</th>
                {COLLECTIBLES.map((g) => (
                  <th key={g}>
                    <GemIcon g={g} size={22} />
                  </th>
                ))}
                <th>보석</th>
                <th>진주<br />보너스</th>
                <th>퀴즈</th>
                <th>총점</th>
                <th>배지</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.team.id}>
                  <td>{r.rank}</td>
                  <td><TeamTag team={r.team} /></td>
                  {COLLECTIBLES.map((g) => <td key={g}>{r.team.vault[g]}</td>)}
                  <td>{gemPoints(r.team.vault)}</td>
                  <td>{pearlBonus(r.team.vault.P)}</td>
                  <td>{r.team.quizCorrect}/{r.team.quizAnswered} (+{r.team.quizCorrect * QUIZ_POINTS})</td>
                  <td><b>{teamScore(r.team)}</b></td>
                  <td className="badge-cell">{r.team.badges.map((b) => <BadgeChip key={b} b={b} />)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">동점이면 퀴즈 정답 수가 많은 모둠이 앞서고, 그것도 같으면 공동 순위입니다.</p>
        </div>

        <div className="card">
          <h2>오늘의 하이라이트</h2>
          <ul className="highlights">
            <li>
              <span>🔒 최고 한 방</span>
              {h.bestBank ? <b>{getTeam(s, h.bestBank.teamId).name} +{h.bestBank.points}점</b> : <i>없음</i>}
            </li>
            <li>
              <span>💥 가장 아까운 수은</span>
              {h.worstBust ? <b>{getTeam(s, h.worstBust.teamId).name} −{h.worstBust.lost}점</b> : <i>없음</i>}
            </li>
            <li>
              <span>✋ 손바닥을 가장 많이 받은 순간</span>
              {h.mostGreed ? <b>{getTeam(s, h.mostGreed.teamId).name} ✋×{h.mostGreed.count}</b> : <i>없음</i>}
            </li>
          </ul>
        </div>

        <div className="card chart-card">
          <h2>수은: 이론 확률 vs 실제 결과</h2>
          <div className="compare-bars">
            <div className="cb-row">
              <span>이론 확률</span>
              <div className="cb-track"><div className="cb-fill theory" style={{ width: `${Math.min(100, theory * 500)}%` }} /></div>
              <b>{(theory * 100).toFixed(1)}%</b>
            </div>
            <div className="cb-row">
              <span>실제 비율</span>
              <div className="cb-track"><div className="cb-fill actual" style={{ width: `${Math.min(100, (draws ? merc / draws : 0) * 500)}%` }} /></div>
              <b>{draws ? ((merc / draws) * 100).toFixed(1) : '0.0'}%</b>
            </div>
            <p className="hint">
              총 {draws}번 꺼내서 수은이 {merc}번 나왔어요 (상대도수 <Frac n={merc} d={draws || 1} />)
            </p>
          </div>
          <RelFreqChart timeline={s.timeline} theory={theory} />
          <p className="discuss">💬 꺼낸 횟수가 많아질수록 실제 비율은 이론 확률에 가까워질까요?</p>
        </div>
      </section>

      <div className="results-actions">
        <button className="btn btn-gold btn-xl" onClick={onNew}>새 게임</button>
      </div>
    </main>
  );
}

/** 꺼낸 횟수에 따른 수은의 상대도수 꺾은선 */
function RelFreqChart({ timeline, theory }: { timeline: string; theory: number }) {
  const W = 560, H = 220, P = { l: 44, r: 16, t: 14, b: 34 };
  const n = timeline.length;
  if (n < 2) return <p className="hint">꺼낸 횟수가 적어 그래프를 그릴 수 없어요.</p>;
  let c = 0;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (timeline[i] === '1') c++;
    pts.push([i + 1, c / (i + 1)]);
  }
  const maxY = Math.max(0.3, ...pts.slice(Math.min(5, n - 1)).map((p) => p[1]));
  const x = (v: number) => P.l + ((v - 1) / (n - 1)) * (W - P.l - P.r);
  const y = (v: number) => H - P.b - (v / maxY) * (H - P.t - P.b);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(Math.min(p[1], maxY)).toFixed(1)}`).join('');
  const yt = [0, 0.1, 0.2, 0.3].filter((v) => v <= maxY + 1e-9);
  return (
    <svg className="relfreq" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="꺼낸 횟수에 따른 수은 상대도수 그래프">
      {yt.map((v) => (
        <g key={v}>
          <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="grid" />
          <text x={P.l - 8} y={y(v) + 4} textAnchor="end" className="axis">{Math.round(v * 100)}%</text>
        </g>
      ))}
      <line x1={P.l} x2={W - P.r} y1={y(theory)} y2={y(theory)} className="theory-line" />
      <text x={W - P.r} y={y(theory) - 6} textAnchor="end" className="axis theory-text">이론 {(theory * 100).toFixed(0)}%</text>
      <path d={d} className="freq-line" />
      <text x={(P.l + W - P.r) / 2} y={H - 6} textAnchor="middle" className="axis">꺼낸 횟수 (1 ~ {n})</text>
    </svg>
  );
}
