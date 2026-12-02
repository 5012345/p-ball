import { useEffect, useRef, useState } from 'react';
import { canAct, canStop, getTeam, ranking, roundOf, teamScore, gemPoints, pearlBonus } from '../engine';
import { sameValue } from '../quiz';
import { connectClient, type ClientTransport } from '../transport';
import { BADGES, COLLECTIBLES, QUIZ_POINTS, teamColor, type ClientAction, type GameState } from '../types';
import {
  Analysis, Answer, BadgeChip, Countdown, Frac, FractionInput, GemIcon, MercuryGauge, TeamTag, Tokens, useNow,
} from '../ui/common';
import { DrawReveal, EventBanner, HandTray, OutcomeCard } from '../ui/stage';

const teamKey = (room: string) => `gembag-team-${room}`;

export function PlayApp({ room }: { room: string }) {
  const [s, setS] = useState<GameState | null>(null);
  const [offset, setOffset] = useState(0);
  const [myTeam, setMyTeam] = useState<number | null>(() => {
    const v = Number(sessionStorage.getItem(teamKey(room)));
    return v > 0 ? v : null;
  });
  const [err, setErr] = useState('');
  const tp = useRef<ClientTransport | null>(null);

  useEffect(() => {
    let alive = true;
    connectClient(room)
      .then((t) => {
        if (!alive) return t.close();
        tp.current = t;
        t.onState((st) => {
          setOffset(st.hostNow - Date.now());
          setS(st);
        });
      })
      .catch((e) => {
        console.error(e);
        setErr('서버에 연결하지 못했습니다. 와이파이를 확인하고 새로고침해 주세요.');
      });
    return () => {
      alive = false;
      tp.current?.close();
    };
  }, [room]);

  const send = (a: Omit<ClientAction, 'cid'>) => {
    const t = tp.current;
    if (t) t.send({ ...a, cid: t.cid } as ClientAction);
  };

  // 접속 유지 신호 + 새로고침 후 자동 재접속
  useEffect(() => {
    if (!s || myTeam === null || !tp.current) return;
    const team = s.teams.find((t) => t.id === myTeam);
    if (!team) return;
    if (team.ownerId === null) send({ t: 'join', teamId: myTeam });
    const id = window.setInterval(() => send({ t: 'ping', teamId: myTeam }), 15_000);
    return () => clearInterval(id);
  }, [!!s, myTeam, s?.teams.find((t) => t.id === myTeam)?.ownerId]);

  const choose = (id: number) => {
    sessionStorage.setItem(teamKey(room), String(id));
    setMyTeam(id);
    send({ t: 'join', teamId: id });
  };
  const leave = () => {
    sessionStorage.removeItem(teamKey(room));
    setMyTeam(null);
  };

  if (err) return <Center><p className="error">{err}</p></Center>;
  if (!s)
    return (
      <Center>
        <div className="spinner" />
        <p>방 {room}에 연결하는 중…</p>
        <p className="hint">선생님 화면이 켜져 있는지 확인하세요.</p>
      </Center>
    );

  const cid = tp.current?.cid;
  const team = myTeam ? s.teams.find((t) => t.id === myTeam) : null;
  if (!team) return <TeamPicker s={s} onPick={choose} cid={cid} />;
  if (team.ownerId && team.ownerId !== cid)
    return (
      <Center>
        <TeamTag team={team} big />
        <p>다른 기기가 이 모둠으로 접속했어요.</p>
        <div className="row-gap">
          <button className="btn btn-gold" onClick={() => send({ t: 'join', teamId: team.id })}>이 기기로 다시 접속</button>
          <button className="btn btn-ghost" onClick={leave}>모둠 다시 고르기</button>
        </div>
      </Center>
    );

  return <TeamView s={s} teamId={team.id} offset={offset} send={send} onLeave={leave} />;
}

function Center({ children }: { children: any }) {
  return <main className="screen tablet center">{children}</main>;
}

function TeamPicker({ s, onPick, cid }: { s: GameState; onPick: (id: number) => void; cid?: string }) {
  return (
    <main className="screen tablet picker">
      <h1>
        <GemIcon g="D" size={40} /> 보석 주머니 <span className="room-chip">방 {s.room}</span>
      </h1>
      <p className="lead">우리 모둠 번호를 누르세요</p>
      <div className="picker-grid">
        {s.teams.map((t) => {
          const taken = !!t.ownerId && t.ownerId !== cid && t.online;
          return (
            <button
              key={t.id}
              className={`picker-btn ${taken ? 'taken' : ''}`}
              style={{ '--tc': teamColor(t.id) } as Record<string, string>}
              onClick={() => onPick(t.id)}
            >
              <b>{t.id}</b>
              <span>모둠</span>
              {taken && <small>접속 중</small>}
            </button>
          );
        })}
      </div>
      <p className="hint">이미 접속 중인 모둠을 누르면 이 기기로 넘어옵니다 (태블릿 교체용).</p>
    </main>
  );
}

// ═════════════════════════ 모둠 화면 ═════════════════════════
function TeamView({
  s, teamId, offset, send, onLeave,
}: { s: GameState; teamId: number; offset: number; send: (a: any) => void; onLeave: () => void }) {
  const now = useNow(offset, 200);
  const team = getTeam(s, teamId);
  const active = s.turn?.teamId === teamId && s.phase !== 'finished';

  if (s.phase === 'lobby')
    return (
      <main className="screen tablet center lobby-wait" style={{ '--tc': teamColor(teamId) } as Record<string, string>}>
        <div className="big-team">{team.name}</div>
        <p className="lead">접속 완료! 선생님이 게임을 시작하면 바로 시작돼요.</p>
        <RulesCard />
        <button className="btn btn-ghost btn-sm" onClick={onLeave}>모둠 다시 고르기</button>
      </main>
    );

  if (s.phase === 'finished') return <MyResult s={s} teamId={teamId} />;

  const cur = getTeam(s, s.turn!.teamId);
  const round = roundOf(s);
  return (
    <main className={`screen tablet game ${active ? 'is-active' : 'is-spectator'}`} style={{ '--tc': teamColor(teamId) } as Record<string, string>}>
      <header className="tb-head">
        <TeamTag team={team} big />
        <span className="tb-score">{teamScore(team)}점</span>
        <span className="tb-round">{round}회차</span>
      </header>
      <div className="rotate-hint">📱↻ 태블릿을 <b>가로</b>로 돌려 주세요</div>
      {s.paused && <div className="tb-paused">⏸ 선생님이 잠시 멈췄어요</div>}
      {active ? (
        <ActiveView s={s} now={now} send={send} teamId={teamId} />
      ) : (
        <SpectatorView s={s} now={now} send={send} teamId={teamId} cur={cur} />
      )}
      <section className="tb-analysis">
        <h3>📊 우리 모둠 상황</h3>
        <Analysis s={s} team={team} active={active} />
      </section>
    </main>
  );
}

function ActiveView({ s, now, send, teamId }: { s: GameState; now: number; send: (a: any) => void; teamId: number }) {
  const turn = s.turn!;
  const [sentIdx, setSentIdx] = useState(-1);
  const [pendingSeq, setPendingSeq] = useState(-1);
  const answered = sentIdx === s.turnIndex;
  const busy = pendingSeq === s.drawSeq; // 요청 보냈고 아직 결과 미도착

  if (s.phase === 'quiz')
    return (
      <section className="tb-main card">
        <div className="your-turn">🎯 우리 차례! 먼저 확률 문제를 풀어요</div>
        <p className="quiz-text">{s.quiz!.text}</p>
        <BagMini s={s} />
        <p className="hint center-text">분수로 입력 · 약분하지 않아도 돼요 · 정답 +{QUIZ_POINTS}점</p>
        <FractionInput
          key={s.turnIndex}
          disabled={answered || s.paused}
          submitLabel={answered ? '채점 중…' : '제출'}
          onSubmit={(n, d) => {
            setSentIdx(s.turnIndex);
            send({ t: 'answer', teamId, num: n, den: d, turnIndex: s.turnIndex });
          }}
        />
        <Countdown until={s.deadline} total={s.settings.quizSec * 1000} now={now} />
      </section>
    );

  if (s.phase === 'quizReveal') return <QuizRevealCard s={s} mine />;

  const lockedReveal = s.revealUntil !== null && now < s.revealUntil;
  const canDraw = canAct(s, now) && !busy;
  const stopOk = canStop(s, now) && !busy;
  return (
    <section className="tb-main card draw-view">
      <MercuryGauge s={s} compact />
      <div className="dv-grid">
      <div className="dv-left tb-stage">
        <DrawReveal s={s} size={160} />
        <EventBanner s={s} />
      </div>
      <div className="dv-right">
      <HandTray s={s} size={34} />
      {s.phase === 'drawing' && (
        <>
          {turn.greedNow.length > 0 && (
            <div key={turn.greedNow.length} className="greed-received">
              ✋×{turn.greedNow.length} 다른 모둠들이 "이제 멈춰!"라고 해요
            </div>
          )}
          <div className="decide-btns">
            <button
              className="btn btn-draw"
              disabled={!canDraw}
              onClick={() => {
                setPendingSeq(s.drawSeq);
                send({ t: 'draw', teamId, seq: s.drawSeq });
              }}
            >
              <GemIcon g="D" size={36} />
              {lockedReveal || busy ? '보석 확인 중…' : turn.draws === 0 ? '첫 보석 꺼내기' : '더 꺼내기'}
            </button>
            <button
              className={`btn btn-stop ${turn.forced ? 'locked' : ''}`}
              disabled={!stopOk}
              onClick={() => {
                setPendingSeq(s.drawSeq);
                send({ t: 'stop', teamId, seq: s.drawSeq });
              }}
            >
              {turn.forced ? '🔒 멈추기 잠김' : '🔒 멈추고 보관'}
            </button>
          </div>
          {turn.forced && !lockedReveal && <div className="ruby-alert">🔥 루비 효과! 한 번 더 꺼내야 합니다</div>}
          {turn.draws === 0 && <p className="hint center-text">첫 보석은 반드시 꺼내야 해요</p>}
          {lockedReveal ? <div className="countdown-placeholder" /> : <Countdown until={s.deadline} total={s.settings.decideSec * 1000} now={now} label="결정" />}
          <p className="hint center-text">시간이 지나면 자동으로 {turn.hand.length === 0 || turn.forced ? '꺼냅니다' : '멈춥니다'}</p>
        </>
      )}
      </div>
      </div>
      <OutcomeCard s={s} />
    </section>
  );
}

function SpectatorView({
  s, now, send, teamId, cur,
}: { s: GameState; now: number; send: (a: any) => void; teamId: number; cur: ReturnType<typeof getTeam> }) {
  const [pressedSeq, setPressedSeq] = useState(-1);
  const [self, setSelf] = useState<{ idx: number; n: number; d: number } | null>(null);
  const turn = s.turn!;

  if (s.phase === 'quiz' || s.phase === 'quizReveal') {
    const mine = self && self.idx === s.turnIndex ? self : null;
    return (
      <section className="tb-main card">
        <div className="watching">
          지금은 <TeamTag team={cur} /> 차례 · 함께 풀어 보기 <small>(점수 없음)</small>
        </div>
        <p className="quiz-text">{s.quiz!.text}</p>
        {s.phase === 'quiz' && (
          <>
            <BagMini s={s} />
            {mine ? (
              <p className="self-sent">
                내 답 <Frac n={mine.n} d={mine.d} /> — 정답 공개를 기다려요
              </p>
            ) : (
              <FractionInput submitLabel="내 답 확인용 저장" onSubmit={(n, d) => setSelf({ idx: s.turnIndex, n, d })} />
            )}
            <Countdown until={s.deadline} total={s.settings.quizSec * 1000} now={now} />
          </>
        )}
        {s.phase === 'quizReveal' && (
          <>
            <QuizRevealCard s={s} />
            {mine && (
              <p className={`self-check ${sameValue(mine.n, mine.d, s.quiz!.num, s.quiz!.den) ? 'ok' : 'no'}`}>
                우리 답 <Frac n={mine.n} d={mine.d} /> → {sameValue(mine.n, mine.d, s.quiz!.num, s.quiz!.den) ? '⭕ 맞았어요!' : '❌ 다시 생각해 봐요'}
              </p>
            )}
          </>
        )}
      </section>
    );
  }

  const can = canStop(s, now) && !turn.greedNow.includes(teamId) && pressedSeq !== s.drawSeq;
  const pressed = turn.greedNow.includes(teamId) || pressedSeq === s.drawSeq;
  return (
    <section className="tb-main card draw-view">
      <div className="watching">
        지금은 <TeamTag team={cur} /> 차례
      </div>
      <MercuryGauge s={s} compact />
      <div className="dv-grid">
      <div className="dv-left tb-stage small">
        <DrawReveal s={s} size={130} />
        <EventBanner s={s} />
      </div>
      <div className="dv-right">
      <HandTray s={s} size={30} />
      {s.phase === 'drawing' && (
        <div className="greed-box">
          <button
            className={`btn btn-greed ${pressed ? 'pressed' : ''}`}
            disabled={!can}
            onClick={() => {
              setPressedSeq(s.drawSeq);
              send({ t: 'greed', teamId, seq: s.drawSeq });
            }}
          >
            <span className="greed-emoji">✋</span>
            {pressed ? '보냈어요!' : '욕심쟁이!'}
          </button>
          <p className="hint">
            {turn.forced
              ? '루비 효과로 지금은 멈출 수 없어요'
              : turn.hand.length === 0
                ? '첫 보석을 꺼낸 뒤에 누를 수 있어요'
                : '"이제 멈추는 게 좋겠어!"라고 생각하면 누르세요 (꺼낼 때마다 1번)'}
          </p>
          {turn.greedNow.length > 0 && <p className="greed-now">지금까지 ✋×{turn.greedNow.length}</p>}
        </div>
      )}
      </div>
      </div>
      <OutcomeCard s={s} />
    </section>
  );
}

function QuizRevealCard({ s, mine = false }: { s: GameState; mine?: boolean }) {
  const r = s.turn?.quizResult;
  const q = s.quiz!;
  if (!r) return null;
  return (
    <section className={`${mine ? 'tb-main card' : ''} quiz-result ${r.correct ? 'ok' : 'no'}`}>
      {mine && <p className="quiz-text small">{q.text}</p>}
      <div className="stamp">{r.correct ? `⭕ 정답! +${QUIZ_POINTS}점` : r.timeout ? '⏰ 시간 초과' : '❌ 아쉬워요'}</div>
      <div className="quiz-answer-row">
        {!r.timeout && r.num !== null && (
          <span className="submitted">
            제출 <Frac n={r.num} d={r.den!} />
          </span>
        )}
        <span className="correct-ans">
          정답 <Answer num={q.num} den={q.den} />
        </span>
      </div>
      <div className="explain">
        <Tokens tokens={q.explain} />
      </div>
      {mine && <p className="hint">잠시 후 보석 꺼내기가 시작돼요!</p>}
    </section>
  );
}

function BagMini({ s }: { s: GameState }) {
  return (
    <div className="bag-mini" aria-label="주머니 속 보석 개수">
      {(['D', 'R', 'S', 'P', 'G', 'E', 'M'] as const).map((g) => (
        <span key={g}>
          <GemIcon g={g} size={24} />
          <b>{s.bag[g]}</b>
        </span>
      ))}
      <span className="bm-total">
        합계 <b>{Object.values(s.bag).reduce((a, b) => a + b, 0)}</b>
      </span>
    </div>
  );
}

function RulesCard() {
  return (
    <div className="card rules-card">
      <h3>규칙 한눈에 보기</h3>
      <ol>
        <li>내 차례가 오면 먼저 <b>확률 문제</b>를 풀어요 (정답 +3점).</li>
        <li>주머니에서 보석을 꺼내고, <b>더 꺼낼지 / 멈출지</b> 골라요.</li>
        <li>멈추면 손에 든 보석이 <b>금고</b>에 안전하게 보관돼요.</li>
        <li>
          <GemIcon g="M" size={20} /> <b>수은</b>이 나오면 이번 차례에 모은 보석을 모두 잃어요!
        </li>
        <li>
          <GemIcon g="R" size={20} /> 루비: 다음 꺼내기 강제 · <GemIcon g="S" size={20} /> 사파이어 2개째: 자동 보관 ·{' '}
          <GemIcon g="E" size={20} /> 에메랄드: 바로 다음 수은 막기 · <GemIcon g="P" size={20} /> 진주 5개마다 +10점
        </li>
        <li>다른 모둠 차례에는 ✋ <b>욕심쟁이</b> 버튼으로 "이제 멈춰!"를 외칠 수 있어요.</li>
      </ol>
    </div>
  );
}

function MyResult({ s, teamId }: { s: GameState; teamId: number }) {
  const rows = ranking(s.teams);
  const me = rows.find((r) => r.team.id === teamId)!;
  const t = me.team;
  return (
    <main className="screen tablet center my-result" style={{ '--tc': teamColor(teamId) } as Record<string, string>}>
      <div className="big-rank">{me.rank === 1 ? '🏆' : me.rank === 2 ? '🥈' : me.rank === 3 ? '🥉' : '🎖️'}</div>
      <h1>
        {t.name} {me.rank}위{rows.filter((r) => r.rank === me.rank).length > 1 ? ' (공동)' : ''}
      </h1>
      <div className="card score-break">
        <div><span>보석 점수</span><b>{gemPoints(t.vault)}점</b></div>
        <div><span>진주 보너스</span><b>{pearlBonus(t.vault.P)}점</b></div>
        <div><span>퀴즈 ({t.quizCorrect}/{t.quizAnswered} 정답)</span><b>{t.quizCorrect * QUIZ_POINTS}점</b></div>
        <div className="total"><span>총점</span><b>{me.score}점</b></div>
        <div className="vault-line">
          {COLLECTIBLES.map((g) => (
            <span key={g}>
              <GemIcon g={g} size={26} />×{t.vault[g]}
            </span>
          ))}
        </div>
      </div>
      <div className="card">
        <h3>받은 배지</h3>
        {t.badges.length ? (
          <div className="badge-list">{t.badges.map((b) => <BadgeChip key={b} b={b} withDesc />)}</div>
        ) : (
          <p className="hint">이번 게임에서는 배지가 없어요. 다음엔 {BADGES.genius.icon} 확률 천재에 도전!</p>
        )}
      </div>
      <p className="hint">전자칠판에서 전체 결과를 확인하세요.</p>
    </main>
  );
}
