/** 뽑기 연출 — 전자칠판과 태블릿이 함께 사용 */
import { GEM_INFO, type GameState, type Gem } from '../types';
import { handPoints } from '../engine';
import { GemIcon } from './common';

export function BagSvg({ size = 200 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <radialGradient id="bagG" cx="40%" cy="40%" r="75%">
          <stop offset="0%" stopColor="#a86b3c" />
          <stop offset="100%" stopColor="#5c3317" />
        </radialGradient>
      </defs>
      <path d="M62 62 C30 90 22 150 50 176 C75 196 125 196 150 176 C178 150 170 90 138 62 Z" fill="url(#bagG)" />
      <path d="M58 46 C72 58 128 58 142 46 L138 66 C120 74 80 74 62 66 Z" fill="#7a4521" />
      <path d="M70 64 C90 76 110 76 130 64" stroke="#ffc93c" strokeWidth="6" fill="none" strokeLinecap="round" />
      <circle cx="132" cy="70" r="7" fill="#ffc93c" />
      <path d="M132 76 l-6 22 M132 76 l8 20" stroke="#ffc93c" strokeWidth="4" strokeLinecap="round" />
      <path d="M60 110 C62 140 70 160 88 172" stroke="#c58b5c" strokeWidth="5" fill="none" opacity="0.5" strokeLinecap="round" />
      <text x="100" y="140" textAnchor="middle" fontSize="40" opacity="0.9">💎</text>
    </svg>
  );
}

export const KIND_TEXT: Record<string, (g: Gem, lost: number) => string> = {
  normal: (g) => `${GEM_INFO[g].name} +${GEM_INFO[g].points}점`,
  ruby: () => '🔥 루비 효과! 한 번 더 꺼내야 합니다',
  shieldOn: () => '🛡️ 에메랄드 보호막! 다음 수은 1회 무효',
  blocked: () => '🛡️ 방어 성공! 수은을 막았습니다',
  bust: (_g, lost) => (lost > 0 ? `💥 수은! 손에 든 ${lost}점이 쓰레기통으로…` : '💥 수은! 차례가 끝났습니다'),
  combo: () => '💙 사파이어 콤보! 자동으로 금고에 보관',
};

/** 주머니 흔들기 → 보석 등장 (lastDraw.seq가 바뀔 때마다 다시 재생) */
export function DrawReveal({ s, size = 200 }: { s: GameState; size?: number }) {
  const ld = s.lastDraw && s.turn && s.lastDraw.teamId === s.turn.teamId ? s.lastDraw : null;
  return (
    <div className="reveal" style={{ width: size * 1.9, height: size * 1.2 }}>
      <div key={`bag-${ld?.seq ?? 0}`} className={`bag ${ld ? 'shaking' : 'idle'}`}>
        <BagSvg size={size} />
      </div>
      {ld && (
        <div key={`gem-${ld.seq}`} className={`reveal-gem kind-${ld.kind}`}>
          <div className="reveal-glow" style={{ background: GEM_INFO[ld.gem].color }} />
          <GemIcon g={ld.gem} size={size * 0.55} />
          <div className="reveal-name">{GEM_INFO[ld.gem].name}</div>
        </div>
      )}
    </div>
  );
}

export function EventBanner({ s }: { s: GameState }) {
  const ld = s.lastDraw && s.turn && s.lastDraw.teamId === s.turn.teamId ? s.lastDraw : null;
  if (!ld) return <div className="event-banner placeholder" />;
  return (
    <div key={`ev-${ld.seq}`} className={`event-banner ev-${ld.kind}`} role="status">
      {KIND_TEXT[ld.kind](ld.gem, ld.lost)}
    </div>
  );
}

/** 이번 차례 손에 든 보석 */
export function HandTray({ s, size = 44 }: { s: GameState; size?: number }) {
  const t = s.turn;
  if (!t) return null;
  const busted = t.outcome?.type === 'bust';
  const banked = t.outcome && t.outcome.type !== 'bust';
  const gems = t.outcome ? t.outcome.gems : t.hand;
  const pts = handPoints(gems);
  return (
    <div className={`hand ${busted ? 'busted' : ''} ${banked ? 'banked' : ''} ${t.shield && !t.outcome ? 'shielded' : ''}`}>
      <div className="hand-head">
        <span>✋ 이번 차례에 모은 보석</span>
        <b className={busted ? 'strike' : ''}>{pts}점</b>
      </div>
      <div className="hand-gems">
        {gems.length === 0 && !busted && <span className="muted">아직 없음</span>}
        {busted && gems.length === 0 && <span className="muted">잃은 보석 없음</span>}
        {gems.map((g, i) => (
          <span key={`${i}-${g}`} className="hand-gem" style={{ animationDelay: busted || banked ? `${0.9 + i * 0.05}s` : '0s' }}>
            <GemIcon g={g} size={size} />
          </span>
        ))}
      </div>
      <div className="hand-status">
        {t.forced && !t.outcome && <span className="chip chip-ruby">🔒 루비: 멈추기 잠김</span>}
        {t.sapphires > 0 && <span className="chip chip-sapph">💙 사파이어 {t.sapphires}/2</span>}
        {t.shield && !t.outcome && <span className="chip chip-green">🛡️ 보호막 ON</span>}
        <span className="chip">꺼낸 횟수 {t.draws}</span>
      </div>
    </div>
  );
}

export function OutcomeCard({ s }: { s: GameState }) {
  const o = s.turn?.outcome;
  if (!o || s.phase !== 'turnEnd') return null;
  const delayed = o.type === 'bust' || o.type === 'combo';
  const style = { animationDelay: delayed ? `${s.settings.revealMs / 1000 + 0.2}s` : '0s' };
  if (o.type === 'bust')
    return (
      <div className="outcome bust" style={style}>
        <div className="outcome-icon">💥</div>
        <div className="outcome-title">수은! 실패</div>
        <div className="outcome-sub">{o.lost > 0 ? `손에 든 보석 ${o.gems.length}개 (${o.lost}점)를 잃었습니다` : '잃은 보석은 없어요'}</div>
        <div className="outcome-note">금고의 보석은 안전해요</div>
      </div>
    );
  if (o.type === 'empty')
    return (
      <div className="outcome" style={style}>
        <div className="outcome-title">주머니가 비었습니다</div>
      </div>
    );
  return (
    <div className={`outcome bank ${o.type}`} style={style}>
      <div className="outcome-icon">{o.type === 'combo' ? '💙' : '🔒'}</div>
      <div className="outcome-title">{o.type === 'combo' ? '사파이어 콤보! 자동 보관' : '금고에 보관!'}</div>
      <div className="outcome-points">+{o.gained}점</div>
      {o.bonus > 0 && <div className="outcome-sub">⚪ 진주 보너스 +{o.bonus}점 포함</div>}
    </div>
  );
}
