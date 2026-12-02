import { GEM_INFO, GEM_ORDER, type Counts, type Gem, type Quiz, type QuizKind } from './types';

export const bagTotal = (c: Counts) => GEM_ORDER.reduce((a, g) => a + c[g], 0);

export function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export function reduce(n: number, d: number): { n: number; d: number } {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

/** 값이 같은 분수면 정답 (약분하지 않아도 됨) */
export function sameValue(num: number, den: number, ansNum: number, ansDen: number): boolean {
  if (!Number.isInteger(num) || !Number.isInteger(den) || den <= 0 || num < 0) return false;
  return BigInt(num) * BigInt(ansDen) === BigInt(ansNum) * BigInt(den);
}

/** 받침 유무로 조사 선택: 이/가, 은/는 */
export function josa(word: string, withBatchim: string, without: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return word + without;
  return word + ((code - 0xac00) % 28 !== 0 ? withBatchim : without);
}

const nm = (g: Gem) => GEM_INFO[g].name;

function pickWeighted<T>(items: [T, number][], rng: () => number): T {
  const total = items.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [it, w] of items) {
    if ((r -= w) < 0) return it;
  }
  return items[items.length - 1][0];
}

/**
 * 현재 주머니 상황으로 확률 문제를 만든다.
 * 1회차: 한 가지 / 또는 / 아닐 확률 위주, 2회차: 연속 2회(비복원) 문제 추가
 */
export function makeQuiz(bag: Counts, round: 1 | 2, rng: () => number): Quiz {
  const T = bagTotal(bag);
  const avail = GEM_ORDER.filter((g) => bag[g] > 0);

  let kinds: [QuizKind, number][] =
    round === 1
      ? [['single', 3], ['or', 2], ['not', 3]]
      : [['single', 1], ['or', 2], ['not', 2], ['seq', 3]];
  if (avail.length < 2) kinds = kinds.filter(([k]) => k === 'single' || k === 'not');
  if (T < 2) kinds = kinds.filter(([k]) => k !== 'seq');
  const kind = pickWeighted(kinds, rng);

  const pick = (exclude: Gem[] = [], preferMercury = false): Gem => {
    const pool = avail.filter((g) => !exclude.includes(g));
    if (preferMercury && pool.includes('M') && rng() < 0.45) return 'M';
    return pool[Math.floor(rng() * pool.length)];
  };

  const intro = '지금 주머니에서 보석 1개를 꺼낼 때,';
  switch (kind) {
    case 'single': {
      const x = pick([], true);
      const a = bag[x];
      return {
        kind,
        text: `${intro} ${josa(nm(x), '이', '가')} 나올 확률은?`,
        num: a,
        den: T,
        explain: [`전체 ${T}개 중 ${nm(x)} ${a}개 → `, { n: a, d: T }],
      };
    }
    case 'or': {
      const x = pick();
      const y = pick([x]);
      const a = bag[x];
      const b = bag[y];
      return {
        kind,
        text: `${intro} ${nm(x)} 또는 ${josa(nm(y), '이', '가')} 나올 확률은?`,
        num: a + b,
        den: T,
        explain: [`${nm(x)} ${a}개 + ${nm(y)} ${b}개 = ${a + b}개 → `, { n: a + b, d: T }],
      };
    }
    case 'not': {
      const x = pick([], true);
      const a = bag[x];
      return {
        kind,
        text: `${intro} ${josa(nm(x), '이', '가')} 나오지 않을 확률은?`,
        num: T - a,
        den: T,
        explain: [`1 − (${josa(nm(x), '이', '가')} 나올 확률) = 1 − `, { n: a, d: T }, ' = ', { n: T - a, d: T }],
      };
    }
    case 'seq': {
      const x = pick();
      const y = pick([x]);
      const a = bag[x];
      const b = bag[y];
      return {
        kind,
        text: `보석을 연속으로 2개 꺼낼 때 (꺼낸 보석은 다시 넣지 않음), 첫 번째는 ${nm(x)}, 두 번째는 ${josa(nm(y), '이', '가')} 나올 확률은?`,
        num: a * b,
        den: T * (T - 1),
        explain: [
          '첫 번째 ', { n: a, d: T }, ` × (남은 ${T - 1}개 중) 두 번째 `, { n: b, d: T - 1 }, ' = ', { n: a * b, d: T * (T - 1) },
        ],
      };
    }
  }
}
