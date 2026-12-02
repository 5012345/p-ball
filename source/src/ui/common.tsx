import { useEffect, useRef, useState } from 'react';
import { mercuryChance, pearlBonus, ranking, teamScore, turnsUntil } from '../engine';
import { reduce } from '../quiz';
import {
  BADGES, GEM_INFO, PEARL_SET, teamColor,
  type BadgeId, type GameState, type Gem, type Team, type Token,
} from '../types';

// ───────────────────────── 보석 그림 (SVG) ─────────────────────────
export function GemIcon({ g, size = 48, className = '' }: { g: Gem; size?: number; className?: string }) {
  const common = { width: size, height: size, viewBox: '0 0 64 64', className: `gem-svg ${className}`, 'aria-label': GEM_INFO[g].name, role: 'img' };
  switch (g) {
    case 'D':
      return (
        <svg {...common}>
          <polygon points="10,22 21,9 43,9 54,22 32,57" fill="#a8e8fb" />
          <polygon points="10,22 54,22 32,57" fill="#7fd6f5" />
          <polygon points="21,9 32,22 43,9" fill="#e8fbff" />
          <polygon points="10,22 21,9 32,22" fill="#c9f3ff" />
          <polygon points="32,22 43,9 54,22" fill="#bdeefc" />
          <polygon points="22,22 32,57 42,22" fill="#9be2f9" />
          <polyline points="10,22 21,9 43,9 54,22 32,57 10,22 54,22" fill="none" stroke="#e8fbff" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'R':
      return (
        <svg {...common}>
          <polygon points="32,5 56,19 56,45 32,59 8,45 8,19" fill="#c9184a" />
          <polygon points="32,15 46,23 46,41 32,49 18,41 18,23" fill="#ff4d6d" />
          <polygon points="32,5 56,19 46,23 32,15" fill="#ff8fa3" />
          <polygon points="8,19 32,5 32,15 18,23" fill="#ff758f" />
          <polygon points="18,23 32,15 46,23 32,30" fill="#ffb3c1" />
          <polygon points="8,45 18,41 32,49 32,59" fill="#a4133c" />
        </svg>
      );
    case 'S':
      return (
        <svg {...common}>
          <polygon points="22,6 42,6 57,21 57,43 42,58 22,58 7,43 7,21" fill="#1d4ed8" />
          <polygon points="25,15 39,15 48,24 48,40 39,49 25,49 16,40 16,24" fill="#4d8dff" />
          <polygon points="22,6 42,6 39,15 25,15" fill="#93b8ff" />
          <polygon points="7,21 22,6 25,15 16,24" fill="#6fa1ff" />
          <polygon points="25,15 39,15 48,24 32,30 16,24" fill="#a8c7ff" opacity="0.85" />
          <polygon points="7,43 16,40 25,49 22,58" fill="#1e3a8a" />
        </svg>
      );
    case 'P':
      return (
        <svg {...common}>
          <defs>
            <radialGradient id="pearlG" cx="38%" cy="34%" r="70%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="55%" stopColor="#efe8dc" />
              <stop offset="100%" stopColor="#bfb2a0" />
            </radialGradient>
          </defs>
          <circle cx="32" cy="33" r="23" fill="url(#pearlG)" />
          <ellipse cx="24" cy="24" rx="7" ry="4.5" fill="#fff" opacity="0.9" transform="rotate(-30 24 24)" />
          <circle cx="40" cy="44" r="3" fill="#fff" opacity="0.35" />
        </svg>
      );
    case 'G':
      return (
        <svg {...common}>
          <polygon points="6,48 16,22 48,22 58,48" fill="#e0a100" />
          <polygon points="16,22 48,22 44,30 20,30" fill="#ffe066" />
          <polygon points="6,48 16,22 20,30 13,48" fill="#ffd43b" />
          <polygon points="20,30 44,30 51,48 13,48" fill="#ffc93c" />
          <polygon points="44,30 48,22 58,48 51,48" fill="#c98a00" />
          <rect x="6" y="48" width="52" height="6" fill="#a66f00" rx="1" />
          <path d="M22 38h20" stroke="#fff3bf" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
        </svg>
      );
    case 'E':
      return (
        <svg {...common}>
          <polygon points="18,6 46,6 56,16 56,48 46,58 18,58 8,48 8,16" fill="#087f5b" />
          <polygon points="22,14 42,14 48,20 48,44 42,50 22,50 16,44 16,20" fill="#20c997" />
          <polygon points="26,21 38,21 41,24 41,40 38,43 26,43 23,40 23,24" fill="#63e6be" />
          <polygon points="18,6 46,6 42,14 22,14" fill="#38d9a9" />
          <polygon points="8,16 18,6 22,14 16,20" fill="#12b886" />
        </svg>
      );
    case 'M':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="mercG" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f1f3f5" />
              <stop offset="45%" stopColor="#adb5bd" />
              <stop offset="100%" stopColor="#495057" />
            </linearGradient>
          </defs>
          <path d="M32 5 C40 20 52 30 52 42 A20 20 0 0 1 12 42 C12 30 24 20 32 5 Z" fill="url(#mercG)" />
          <ellipse cx="24" cy="38" rx="5" ry="8" fill="#fff" opacity="0.7" transform="rotate(20 24 38)" />
          <text x="32" y="50" textAnchor="middle" fontSize="12" fontWeight="900" fill="#343a40" opacity="0.6">Hg</text>
        </svg>
      );
  }
}

// ───────────────────────── 분수 ─────────────────────────
export function Frac({ n, d, big = false }: { n: number | string; d: number | string; big?: boolean }) {
  return (
    <span className={`frac ${big ? 'frac-big' : ''}`} aria-label={`${d}분의 ${n}`}>
      <span className="frac-n">{n}</span>
      <span className="frac-d">{d}</span>
    </span>
  );
}

export function Tokens({ tokens }: { tokens: Token[] }) {
  return (
    <span className="tokens">
      {tokens.map((t, i) => (typeof t === 'string' ? <span key={i}>{t}</span> : <Frac key={i} n={t.n} d={t.d} />))}
    </span>
  );
}

/** 정답 분수 (약분형도 함께) */
export function Answer({ num, den, big = false }: { num: number; den: number; big?: boolean }) {
  const r = reduce(num, den);
  const same = r.n === num && r.d === den;
  return (
    <span className="answer">
      <Frac n={num} d={den} big={big} />
      {!same && (
        <>
          <span className="eq">=</span>
          <Frac n={r.n} d={r.d} big={big} />
        </>
      )}
    </span>
  );
}

// ───────────────────────── 시간 ─────────────────────────
/** 화면 갱신용 현재 시각 (교사 시계 기준으로 보정) */
export function useNow(offset = 0, ms = 250): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offset), ms);
    return () => clearInterval(id);
  }, [offset, ms]);
  return now;
}

export function Countdown({ until, total, now, label }: { until: number | null; total: number; now: number; label?: string }) {
  if (until === null) return null;
  const left = Math.max(0, until - now);
  const sec = Math.ceil(left / 1000);
  const pct = Math.max(0, Math.min(100, (left / total) * 100));
  const warn = sec <= 10;
  return (
    <div className={`countdown ${warn ? 'warn' : ''}`} role="timer" aria-live="off">
      <div className="countdown-bar" style={{ width: `${pct}%` }} />
      <span className="countdown-text">
        {label ?? '남은 시간'} <b>{sec}</b>초
      </span>
    </div>
  );
}

// ───────────────────────── 수은 게이지 ─────────────────────────
export function MercuryGauge({ s, compact = false }: { s: GameState; compact?: boolean }) {
  const { m, total, p } = mercuryChance(s.bag);
  const hidden = s.phase === 'quiz';
  const pct = p * 100;
  const level = pct < 6 ? 'low' : pct < 10 ? 'mid' : 'high';
  const fill = Math.min(100, (pct / 20) * 100);
  const shield = s.turn?.shield && (s.phase === 'drawing');
  return (
    <div className={`gauge ${compact ? 'gauge-compact' : ''} ${hidden ? 'gauge-hidden' : ''} lv-${level}`}>
      <div className="gauge-label">
        <div className="gl-row">
          <GemIcon g="M" size={compact ? 22 : 30} />
          <span>수은이 나올 확률</span>
        </div>
        {shield && <div className="gauge-shield">🛡️ 보호막: 다음 수은 무효</div>}
      </div>
      <div className="gauge-track" aria-hidden="true">
        <div className="gauge-fill" style={{ width: hidden ? '0%' : `${fill}%` }} />
        {[5, 10, 15].map((t) => (
          <span key={t} className="gauge-tick" style={{ left: `${(t / 20) * 100}%` }}>
            {t}%
          </span>
        ))}
      </div>
      <div className="gauge-value">
        {hidden ? (
          <span className="gauge-q" title="문제 풀이 후 공개">?</span>
        ) : (
          <>
            <Frac n={m} d={total} />
            <b>{pct.toFixed(1)}%</b>
          </>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── 모둠/배지 ─────────────────────────
export function TeamTag({ team, big = false }: { team: Team; big?: boolean }) {
  return (
    <span className={`team-tag ${big ? 'big' : ''}`} style={{ '--tc': teamColor(team.id) } as Record<string, string>}>
      <span className="team-dot" />
      {team.name}
    </span>
  );
}

export function BadgeChip({ b, withDesc = false }: { b: BadgeId; withDesc?: boolean }) {
  const info = BADGES[b];
  return (
    <span className="badge-chip" title={info.desc}>
      <span className="badge-icon">{info.icon}</span>
      <span>{info.name}</span>
      {withDesc && <small>{info.desc}</small>}
    </span>
  );
}

// ───────────────────────── 분수 입력 ─────────────────────────
export function FractionInput({
  onSubmit, disabled, submitLabel = '제출', autoFocus = false,
}: { onSubmit: (n: number, d: number) => void; disabled?: boolean; submitLabel?: string; autoFocus?: boolean }) {
  const [n, setN] = useState('');
  const [d, setD] = useState('');
  const nRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (autoFocus) nRef.current?.focus();
  }, [autoFocus]);
  const clean = (v: string) => v.replace(/[^0-9]/g, '').slice(0, 6);
  const valid = n !== '' && d !== '' && Number(d) > 0;
  const submit = () => valid && !disabled && onSubmit(Number(n), Number(d));
  return (
    <div className="frac-input">
      <div className="frac-input-box">
        <input
          ref={nRef} aria-label="분자" inputMode="numeric" pattern="[0-9]*" value={n} disabled={disabled}
          placeholder="분자" onChange={(e: any) => setN(clean(e.target.value))}
          onKeyDown={(e: any) => e.key === 'Enter' && submit()}
        />
        <div className="frac-input-line" />
        <input
          aria-label="분모" inputMode="numeric" pattern="[0-9]*" value={d} disabled={disabled}
          placeholder="분모" onChange={(e: any) => setD(clean(e.target.value))}
          onKeyDown={(e: any) => e.key === 'Enter' && submit()}
        />
      </div>
      <button className="btn btn-gold" disabled={!valid || disabled} onClick={submit}>
        {submitLabel}
      </button>
      {d !== '' && Number(d) === 0 && <p className="hint warn-text">분모는 0이 될 수 없어요.</p>}
    </div>
  );
}

// ───────────────────────── 내 상황 분석 ─────────────────────────
export function Analysis({ s, team, active }: { s: GameState; team: Team; active: boolean }) {
  const rows = ranking(s.teams);
  const me = rows.find((r) => r.team.id === team.id)!;
  const above = rows.filter((r) => r.score > me.score).pop();
  const leader = rows[0];
  const turn = active ? s.turn : null;
  const hand = turn?.hand ?? [];
  const handPts = hand.reduce((a, g) => a + GEM_INFO[g].points, 0);
  const vP = team.vault.P;
  const pearlsInSet = vP % PEARL_SET;
  const handPearls = hand.filter((g) => g === 'P').length;
  const bonusIfBank = pearlBonus(vP + handPearls) - pearlBonus(vP);
  const until = turnsUntil(s, team.id);
  const { m, total, p } = mercuryChance(s.bag);
  const showP = s.phase !== 'quiz';

  return (
    <div className="analysis">
      <div className="an-row an-main">
        <div>
          <small>현재 점수</small>
          <b className="an-score">{teamScore(team)}점</b>
        </div>
        <div>
          <small>순위</small>
          <b>{me.rank}위</b>
          <span className="an-sub">
            {me.rank === 1 ? (rows.length > 1 && rows[1].score === me.score ? '공동 선두' : '선두!') : above ? `${above.score - me.score}점 차 (1위와 ${leader.score - me.score}점)` : ''}
          </span>
        </div>
      </div>

      {active && turn && (
        <div className={`an-row an-risk ${handPts > 0 ? 'on' : ''}`}>
          <span>✋ 손에 든 점수</span>
          <b>{handPts}점</b>
          <span className="an-sub">{handPts > 0 ? (turn.shield ? '🛡️ 다음 수은은 막아 줘요' : '⚠️ 수은이 나오면 모두 잃어요') : '아직 꺼낸 보석이 없어요'}</span>
        </div>
      )}

      <div className="an-grid">
        <div className="an-cell">
          <GemIcon g="P" size={26} />
          <span>진주</span>
          <b>
            {pearlsInSet}/{PEARL_SET}
          </b>
          <span className="pearl-dots" aria-hidden="true">
            {Array.from({ length: PEARL_SET }, (_, i) => (
              <i key={i} className={i < pearlsInSet ? 'on' : i < pearlsInSet + handPearls ? 'in-hand' : ''} />
            ))}
          </span>
          <small>
            {bonusIfBank > 0
              ? `지금 멈추면 +${bonusIfBank}점 보너스!`
              : `보너스까지 ${PEARL_SET - pearlsInSet - (active ? handPearls : 0)}개`}
          </small>
        </div>
        {active && turn && (
          <div className="an-cell">
            <GemIcon g="S" size={26} />
            <span>이번 차례 사파이어</span>
            <b>{turn.sapphires}/2</b>
            <small>{turn.sapphires === 1 ? '하나 더 나오면 자동 보관!' : '2개째에 자동 보관'}</small>
          </div>
        )}
        {active && turn && (
          <div className={`an-cell ${turn.shield ? 'glow-green' : ''}`}>
            <GemIcon g="E" size={26} />
            <span>보호막</span>
            <b>{turn.shield ? 'ON' : 'OFF'}</b>
            <small>{turn.shield ? '다음 수은 1회 무효' : '에메랄드를 꺼내면 생겨요'}</small>
          </div>
        )}
        <div className="an-cell">
          <GemIcon g="M" size={26} />
          <span>수은 확률</span>
          <b>{showP ? `${(p * 100).toFixed(1)}%` : '?'}</b>
          <small>{showP ? `${total}개 중 ${m}개` : '문제 풀이 후 공개'}</small>
        </div>
      </div>

      <div className="an-vault">
        <small>금고</small>
        {(['D', 'R', 'S', 'P', 'G', 'E'] as Gem[]).map((g) => (
          <span key={g} className="an-vault-item">
            <GemIcon g={g} size={22} />×{team.vault[g]}
          </span>
        ))}
      </div>

      {!active && until !== null && (
        <p className="an-next">{until === 0 ? '지금 우리 차례!' : until === 1 ? '⏭ 다음이 우리 차례예요!' : `앞으로 ${until}번째가 우리 차례예요`}</p>
      )}
      {!active && until === null && s.phase !== 'finished' && <p className="an-next">우리 모둠의 차례는 모두 끝났어요</p>}
    </div>
  );
}
