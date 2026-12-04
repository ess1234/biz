// 페이지 스크립트 번들 — src/imagemeta.js → <OUT_DIR>/<name>-<ver>.min.js (+ .sri.txt).
// 의존성 없음, esbuild(vite 동봉)로 압축만. 사용: node build.mjs [출력 폴더]  (기본 ../../apps/console/public/js — 콘솔이 /js/ 로 서빙)
// 이름은 PAGESCRIPT_NAME(기본 imagemeta — 제품명 미정 자리표시자), 버전은 PAGESCRIPT_VERSION(기본 0.1.0)
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(process.argv[2] || resolve(here, '../../apps/console/public/js'));
const name = process.env.PAGESCRIPT_NAME || 'imagemeta';
const ver = process.env.PAGESCRIPT_VERSION || '0.1.0';
const out = resolve(outDir, `${name}-${ver}.min.js`);
mkdirSync(outDir, { recursive: true });
const opts = { bundle: false, minify: true, target: ['es2017'], legalComments: 'none', format: 'iife', logLevel: 'silent' };
const sha = (b) => 'sha384-' + createHash('sha384').update(b).digest('base64');
// 12-04 접근성은 따로 받는 모듈 — data-a11y 가 있을 때만 받는다. 본 스크립트는 그 SRI 를 박아 둔다
const outA11y = resolve(outDir, `${name}-${ver}.a11y.min.js`);
await build({ ...opts, entryPoints: [resolve(here, 'src/a11y.js')], outfile: outA11y });
const bufA = readFileSync(outA11y);
await build({ ...opts, entryPoints: [resolve(here, 'src/imagemeta.js')], outfile: out, define: { __A11Y_SRI__: JSON.stringify(sha(bufA)) } });
const buf = readFileSync(out);
const sri = sha(buf);
writeFileSync(resolve(outDir, `${name}-${ver}.sri.txt`), sri + '\n');
// 한도(gzip): 본 스크립트는 모든 방문에 받으니 6KB, 접근성 모듈은 data-a11y 일 때만이라 10KB
for (const [f, b, limit] of [[out, buf, 6 * 1024], [outA11y, bufA, 10 * 1024]]) {
  const gz = gzipSync(b).length;
  console.log(`[pagescript] ${f}  raw ${b.length} B · gzip ${gz} B (한도 ${limit})${b === buf ? ' · ' + sri : ''}`);
  if (gz > limit) { console.error('[pagescript] gzip 한도 초과'); process.exit(1); }
}
