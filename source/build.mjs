// 빌드: src → dist/ (GitHub Pages에 그대로 올리는 정적 파일)
//   node build.mjs            → dist/ 생성
//   node build.mjs --keep-config → 기존 dist/firebase-config.js 를 덮어쓰지 않음
import * as esbuild from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const keep = process.argv.includes('--keep-config');
const out = 'dist';
const savedCfg = keep && existsSync(`${out}/firebase-config.js`) ? readFileSync(`${out}/firebase-config.js`) : null;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync('public', out, { recursive: true });
cpSync('src/styles.css', `${out}/app.css`);
writeFileSync(`${out}/.nojekyll`, '');
if (savedCfg) writeFileSync(`${out}/firebase-config.js`, savedCfg);

await esbuild.build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  format: 'esm',
  target: ['es2020', 'chrome90', 'safari15'],
  outfile: `${out}/app.js`,
  jsx: 'automatic',
  minify: true,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});
// 캐시 방지: 파일 내용이 바뀌면 주소(?v=…)도 바뀌어 태블릿이 새 파일을 받음
const ver = (f) => createHash('sha1').update(readFileSync(`${out}/${f}`)).digest('hex').slice(0, 10);
let html = readFileSync(`${out}/index.html`, 'utf8');
for (const f of ['app.js', 'app.css', 'firebase-config.js']) html = html.replace(`"${f}"`, `"${f}?v=${ver(f)}"`);
writeFileSync(`${out}/index.html`, html);
console.log('✔ dist/ 빌드 완료');
