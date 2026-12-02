/**
 * 통신 계층
 *  - Firebase 모드: firebase-config.js 에 설정이 있으면 Realtime Database + 익명 로그인 사용
 *  - 로컬 모드: 설정이 비어 있으면 같은 브라우저의 탭끼리 BroadcastChannel 로 통신 (교사 혼자 시험용)
 *
 * 구조: 교사 화면(전자칠판)이 유일한 '심판'이다.
 *   rooms/{방}/state   ← 교사 화면만 씀 (JSON 문자열)
 *   rooms/{방}/actions ← 태블릿이 요청을 push, 교사 화면이 읽고 지움
 */
import type { ClientAction, GameState } from './types';

export interface HostTransport {
  publish(state: GameState): void;
  onAction(cb: (a: ClientAction) => void): void;
  close(): void;
}

export interface ClientTransport {
  cid: string;
  onState(cb: (s: GameState) => void): void;
  send(a: ClientAction): void;
  close(): void;
}

interface FirebaseConfig {
  apiKey?: string;
  databaseURL?: string;
  [k: string]: unknown;
}

declare global {
  interface Window {
    GEMBAG_FIREBASE_CONFIG?: FirebaseConfig;
  }
}

export function firebaseConfig(): FirebaseConfig | null {
  const c = window.GEMBAG_FIREBASE_CONFIG;
  return c && c.apiKey && c.databaseURL ? c : null;
}

export const mode = (): 'firebase' | 'local' =>
  firebaseConfig() && !new URLSearchParams(location.search).has('local') ? 'firebase' : 'local';

/** 탭(기기)마다 고유한 id — 새로고침해도 유지 */
export function clientId(): string {
  const k = 'gembag-cid';
  let id = sessionStorage.getItem(k);
  if (!id) {
    id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    sessionStorage.setItem(k, id);
  }
  return id;
}

// ───────────────────────── 로컬 모드 ─────────────────────────
type LocalMsg = { k: 'state'; json: string } | { k: 'hello' } | { k: 'action'; a: ClientAction };

class LocalHost implements HostTransport {
  private ch: BroadcastChannel;
  private last: string | null = null;
  private cbs: ((a: ClientAction) => void)[] = [];
  constructor(room: string) {
    this.ch = new BroadcastChannel(`gembag-${room}`);
    this.ch.onmessage = (e: MessageEvent<LocalMsg>) => {
      const m = e.data;
      if (m.k === 'hello' && this.last) this.ch.postMessage({ k: 'state', json: this.last } satisfies LocalMsg);
      if (m.k === 'action') this.cbs.forEach((cb) => cb(m.a));
    };
  }
  publish(s: GameState) {
    this.last = JSON.stringify(s);
    this.ch.postMessage({ k: 'state', json: this.last } satisfies LocalMsg);
  }
  onAction(cb: (a: ClientAction) => void) {
    this.cbs.push(cb);
  }
  close() {
    this.ch.close();
  }
}

class LocalClient implements ClientTransport {
  cid = clientId();
  private ch: BroadcastChannel;
  private cbs: ((s: GameState) => void)[] = [];
  private timer: number;
  private got = false;
  constructor(room: string) {
    this.ch = new BroadcastChannel(`gembag-${room}`);
    this.ch.onmessage = (e: MessageEvent<LocalMsg>) => {
      const m = e.data;
      if (m.k === 'state') {
        this.got = true;
        const s = JSON.parse(m.json) as GameState;
        this.cbs.forEach((cb) => cb(s));
      }
    };
    // 교사 화면이 늦게 열려도 상태를 받도록 반복 요청
    const hello = () => !this.got && this.ch.postMessage({ k: 'hello' } satisfies LocalMsg);
    hello();
    this.timer = window.setInterval(hello, 1500);
  }
  onState(cb: (s: GameState) => void) {
    this.cbs.push(cb);
  }
  send(a: ClientAction) {
    this.ch.postMessage({ k: 'action', a } satisfies LocalMsg);
  }
  close() {
    clearInterval(this.timer);
    this.ch.close();
  }
}

// ───────────────────────── Firebase 모드 ─────────────────────────
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const load = (u: string): Promise<Any> => import(/* @vite-ignore */ u);

async function firebase() {
  const cfg = firebaseConfig()!;
  const [appM, authM, db] = await Promise.all([
    load(FB + 'firebase-app.js'), load(FB + 'firebase-auth.js'), load(FB + 'firebase-database.js'),
  ]);
  const app = appM.getApps().length ? appM.getApp() : appM.initializeApp(cfg);
  const auth = authM.getAuth(app);
  if (!auth.currentUser) await authM.signInAnonymously(auth);
  return { db, d: db.getDatabase(app), uid: auth.currentUser.uid as string };
}

class FirebaseHost implements HostTransport {
  private offs: (() => void)[] = [];
  constructor(private fb: Awaited<ReturnType<typeof firebase>>, private room: string) {}
  publish(s: GameState) {
    const { db, d } = this.fb;
    db.set(db.ref(d, `rooms/${this.room}/state`), { json: JSON.stringify(s), v: s.v }).catch((e: unknown) =>
      console.error('[gembag] 상태 저장 실패', e),
    );
  }
  onAction(cb: (a: ClientAction) => void) {
    const { db, d } = this.fb;
    const off = db.onChildAdded(db.ref(d, `rooms/${this.room}/actions`), (snap: Any) => {
      const v = snap.val();
      db.remove(snap.ref).catch(() => undefined);
      if (v && typeof v === 'object') cb(v as ClientAction);
    });
    this.offs.push(off);
  }
  close() {
    this.offs.forEach((f) => f());
  }
}

class FirebaseClient implements ClientTransport {
  cid = clientId();
  private offs: (() => void)[] = [];
  constructor(private fb: Awaited<ReturnType<typeof firebase>>, private room: string) {}
  onState(cb: (s: GameState) => void) {
    const { db, d } = this.fb;
    const off = db.onValue(db.ref(d, `rooms/${this.room}/state`), (snap: Any) => {
      const v = snap.val();
      if (v?.json) cb(JSON.parse(v.json) as GameState);
    });
    this.offs.push(off);
  }
  send(a: ClientAction) {
    const { db, d, uid } = this.fb;
    db.push(db.ref(d, `rooms/${this.room}/actions`), { ...a, uid }).catch((e: unknown) =>
      console.error('[gembag] 전송 실패', e),
    );
  }
  close() {
    this.offs.forEach((f) => f());
  }
}

/** 교사 화면: 방 코드를 확보하고 연결. 이미 다른 교사가 쓰는 코드면 실패(false). */
export async function connectHost(room: string): Promise<HostTransport | null> {
  if (mode() === 'local') return new LocalHost(room);
  const fb = await firebase();
  const { db, d, uid } = fb;
  try {
    await db.set(db.ref(d, `rooms/${room}/hostUid`), uid);
    await db.set(db.ref(d, `rooms/${room}/createdAt`), Date.now());
  } catch {
    return null; // 다른 교사가 사용 중인 방
  }
  return new FirebaseHost(fb, room);
}

export async function connectClient(room: string): Promise<ClientTransport> {
  if (mode() === 'local') return new LocalClient(room);
  return new FirebaseClient(await firebase(), room);
}

// ───────────────────────── 교사 비밀번호 ─────────────────────────
/**
 * 교사 비밀번호 확인 — 비밀번호는 코드에 없고 Firebase DB의 config/teacherPw 에만 있다(누구도 읽기 불가).
 * teacherKeys/{내 uid} 에 입력값을 쓰면, DB 규칙이 config/teacherPw 와 같은 경우에만 쓰기를 허용한다.
 * 방(rooms/…/hostUid)은 이 확인을 통과한 기기만 만들 수 있다.
 * 로컬 테스트 모드는 이 브라우저 안에서만 동작해 학생 기기에 영향을 줄 수 없으므로 잠그지 않는다.
 */
export async function verifyTeacher(pw: string): Promise<'ok' | 'wrong' | 'error'> {
  if (mode() === 'local') return 'ok';
  try {
    const { db, d, uid } = await firebase();
    const key = db.ref(d, `teacherKeys/${uid}`);
    try {
      await db.set(key, pw);
    } catch (e) {
      // 콘솔에서 비밀번호를 '숫자'로 저장한 경우도 인식
      if (!/^\d{1,15}$/.test(pw)) throw e;
      await db.set(key, Number(pw));
    }
    return 'ok';
  } catch (e) {
    const msg = String((e as { code?: string; message?: string })?.code ?? (e as Error)?.message ?? e);
    return /permission|PERMISSION_DENIED/i.test(msg) ? 'wrong' : 'error';
  }
}
