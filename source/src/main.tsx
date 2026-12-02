import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { HostApp } from './host/HostApp';
import { PlayApp } from './play/PlayApp';
import { GemIcon } from './ui/common';
import { mode } from './transport';

function route() {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  const [page, arg] = h.split('/');
  return { page, arg };
}

function Landing() {
  const [code, setCode] = useState('');
  const go = () => code.length === 4 && (location.hash = `#/play/${code}`);
  return (
    <main className="screen landing">
      <h1>
        <span className="title-gems">
          <GemIcon g="S" size={60} />
          <GemIcon g="D" size={72} />
          <GemIcon g="E" size={60} />
        </span>
        보석 주머니
      </h1>
      <p className="lead">확률로 승부하는 모둠 대전 보석 게임</p>
      <div className="landing-grid">
        <section className="card">
          <h2>📺 선생님</h2>
          <p>전자칠판에서 방을 만들고 게임을 진행해요.</p>
          <a className="btn btn-gold btn-xl" href="#/host">중계 화면 열기</a>
        </section>
        <section className="card">
          <h2>📱 모둠 태블릿</h2>
          <p>QR을 찍거나 방 번호 4자리를 입력하세요.</p>
          <div className="join-row">
            <input
              aria-label="방 번호" inputMode="numeric" maxLength={4} placeholder="0000" value={code}
              onChange={(e: any) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
              onKeyDown={(e: any) => e.key === 'Enter' && go()}
            />
            <button className="btn btn-gold" disabled={code.length !== 4} onClick={go}>참가</button>
          </div>
        </section>
      </div>
      <p className="hint">{mode() === 'firebase' ? '🌐 Firebase 연결 모드' : '🧪 로컬 테스트 모드 — firebase-config.js를 채우면 태블릿과 연결됩니다'}</p>
    </main>
  );
}

function App() {
  const [r, setR] = useState(route());
  useEffect(() => {
    const on = () => setR(route());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  if (r.page === 'host') return <HostApp />;
  if (r.page === 'play' && /^\d{4}$/.test(r.arg ?? '')) return <PlayApp key={r.arg} room={r.arg!} />;
  return <Landing />;
}

createRoot(document.getElementById('root')!).render(<App />);
