// 本地打包脚本：把 novel 插件按 WhaleLife 官方 .wlpkg.gz 格式组装。
// 格式：gzip(level 6) → 首行 inventory JSON（format 1, files[{path,size,sha256}]）→ 按清单顺序拼接原始字节。
// 用法：node scripts/build-wlpkg.mjs [输出目录]（默认 ./dist；可用 WLPKG_PLATFORM / WLPKG_ARCH 覆盖平台标识）
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, sep, dirname, basename, resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pkgYaml = readFileSync(join(root, 'plugin.yaml'), 'utf8');
const pkgName = /^id:\s*(\S+)/m.exec(pkgYaml)?.[1] ?? basename(root);
const version = /^version:\s*(\S+)/m.exec(pkgYaml)?.[1] ?? '0.0.0';
const outDir = resolve(process.argv[2] ?? process.env.WLPKG_OUT_DIR ?? join(root, 'dist'));
const platform = process.env.WLPKG_PLATFORM ?? process.platform;
const arch = process.env.WLPKG_ARCH ?? process.arch;
const out = join(outDir, `${pkgName}-${version}-${platform}-${arch}.wlpkg.gz`);

const EXCLUDE_DIRS = new Set(['data', 'node_modules', '.git', '.backup', '.idea', '.vscode', 'scripts']);
const EXCLUDE_FILES = new Set(['tsconfig.check.json', 'SELFTEST.md']);

function walk(dir, prefix, acc) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = (prefix ? prefix + '/' : '') + name;
    const st = statSync(full);
    if (st.isDirectory()) {
      if (EXCLUDE_DIRS.has(name)) continue; // 持久数据与依赖不进包
      walk(full, rel, acc);
    } else {
      if (EXCLUDE_FILES.has(name)) continue;
      if (name.endsWith('.log')) continue;
      acc.push(rel);
    }
  }
}

const rels = [];
walk(root, '', rels);
const list = rels.sort();

const files = list.map((p) => {
  const rel = p.split(sep).join('/');
  const bytes = readFileSync(join(root, p));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { path: rel, size: bytes.length, sha256, bytes };
});

if (!files.some((f) => f.path === 'plugin.yaml')) throw new Error('缺少 plugin.yaml');
for (const f of files) {
  if (/^(data|config|config\.json|config\.yml|config\.yaml|settings\.json|\.env)/.test(f.path.toLowerCase())) {
    throw new Error(`持久路径禁止进包：${f.path}`);
  }
}

const manifest = files.map(({ path, size, sha256 }) => ({ path, size, sha256 }));
const header = Buffer.from(JSON.stringify({ format: 1, files: manifest }) + '\n', 'utf8');
const body = Buffer.concat([header, ...files.map((f) => f.bytes)]);
const gz = gzipSync(body, { level: 6 });

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, gz);

const pkgSha256 = createHash('sha256').update(gz).digest('hex');

// 自检：按官方解包逻辑回读，逐文件重算 SHA-256。
const decoded = gunzipSync(gz);
const nl = decoded.indexOf(10);
const inventory = JSON.parse(decoded.subarray(0, nl).toString('utf8'));
let offset = nl + 1;
for (const f of inventory.files) {
  const chunk = decoded.subarray(offset, offset + f.size);
  offset += f.size;
  if (chunk.length !== f.size) throw new Error(`文件截断：${f.path}`);
  if (createHash('sha256').update(chunk).digest('hex') !== f.sha256) throw new Error(`摘要不符：${f.path}`);
}
if (offset !== decoded.length) throw new Error('清单之外存在多余字节');

console.log('files:', files.length);
for (const f of manifest) console.log(`  ${f.path}  ${f.size}  ${f.sha256.slice(0, 12)}…`);
console.log('package:', out);
console.log('packageBytes:', gz.length);
console.log('packageSha256:', pkgSha256);
