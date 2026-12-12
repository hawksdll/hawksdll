#!/usr/bin/env node
/**
 * 建置腳本：掃描 photos/ → 壓縮圖片 → 注入資料 → 編譯 CSS → 輸出 dist/
 *
 *   npm run build
 *
 * 規則請見 README.md。任何資料格式錯誤都會中止並用中文說明，
 * 這樣 GitHub 上線的舊版網站不會被壞掉的資料覆蓋。
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...parts) => path.join(ROOT, ...parts);
const DIST = P('dist');
const CACHE = P('.cache', 'img');
const PHOTOS = P('photos');

const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const UNSUPPORTED_EXT = new Set(['.heic', '.heif', '.tif', '.tiff', '.bmp', '.gif', '.avif', '.raw', '.cr2', '.nef', '.dng']);
const SIZES = { thumb: 800, large: 1800 };
const BIG_FILE_WARN = 8 * 1024 * 1024;

const warnings = [];
const warn = (msg) => {
  warnings.push(msg);
  console.warn(`⚠️  ${msg}`);
};
const fail = (msg) => {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
};
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

/* ---------- 小工具 ---------- */

async function readJson(file, label) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    fail(`讀不到 ${label}：${rel(file)}`);
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    const hint = /[「」“”‘’，：]/.test(text)
      ? '\n   提示：檔案裡有全形的引號或標點（「」“”，：），JSON 的引號與逗號必須是半形 " 與 ,'
      : '\n   常見原因：少了或多了逗號、引號沒有成對、最後一項後面多了逗號。';
    fail(`${label} 格式有誤：${e.message}\n   檔案：${rel(file)}${hint}`);
  }
}

const escAttr = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');

/** 解析「01-名稱」：回傳序號與其餘文字 */
function parseOrdered(name) {
  const m = name.match(/^(\d+)[-_.\s]*(.*)$/s);
  return m ? { num: Number(m[1]), rest: m[2].trim() } : { num: null, rest: name.trim() };
}

const collator = new Intl.Collator('zh-Hant', { numeric: true });
function compareOrdered(a, b) {
  const pa = parseOrdered(a);
  const pb = parseOrdered(b);
  if (pa.num !== null && pb.num !== null && pa.num !== pb.num) return pa.num - pb.num;
  if (pa.num !== null && pb.num === null) return -1;
  if (pa.num === null && pb.num !== null) return 1;
  return collator.compare(a, b);
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/* ---------- 圖片處理 ---------- */

let sharp;
async function loadSharp() {
  try {
    sharp = (await import('sharp')).default;
  } catch (e) {
    const detail = String(e?.message || e).split('\n').slice(0, 6).join('\n   ');
    fail(
      `圖片處理套件 sharp 無法載入。\n   目前 Node 版本：${process.version}　系統：${process.platform}/${process.arch}\n   實際錯誤：\n   ${detail}\n\n` +
        '   可嘗試：1) 確認是在含有 package.json 的資料夾執行；2) 刪除 node_modules 資料夾後重跑 npm install；\n' +
        '   3) Node 版本需為 20 以上（建議 22 LTS）；4) 若錯誤提到 @img 或 optional，執行：npm install --include=optional'
    );
  }
}

const imageJobs = new Map(); // 原檔絕對路徑 → Promise<圖片資訊>

function processImage(abs) {
  if (!imageJobs.has(abs)) imageJobs.set(abs, doProcessImage(abs));
  return imageJobs.get(abs);
}

async function doProcessImage(abs) {
  const buf = await fs.readFile(abs);
  if (buf.length > BIG_FILE_WARN) {
    warn(`${rel(abs)} 檔案達 ${(buf.length / 1048576).toFixed(1)} MB，建議先縮到長邊 2400px 以內再放入，可加快上傳與建置。`);
  }
  const key = sha1(buf).slice(0, 12);
  const names = { thumb: `${key}-${SIZES.thumb}.webp`, large: `${key}-${SIZES.large}.webp` };
  const metaFile = path.join(CACHE, `${key}.json`);

  let info;
  const cached = existsSync(metaFile) && existsSync(path.join(CACHE, names.thumb)) && existsSync(path.join(CACHE, names.large));
  if (cached) {
    info = JSON.parse(await fs.readFile(metaFile, 'utf8'));
  } else {
    await fs.mkdir(CACHE, { recursive: true });
    const base = sharp(buf, { failOn: 'none' }).rotate(); // 依 EXIF 轉正
    const [t, l] = await Promise.all([
      base.clone().resize({ width: SIZES.thumb, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(CACHE, names.thumb)),
      base.clone().resize({ width: SIZES.large, withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(CACHE, names.large)),
    ]);
    // 原圖比例（以放大版輸出為準，已套用 EXIF 轉正）
    info = { thumbW: t.width, largeW: l.width, w: l.width, h: l.height };
    await fs.writeFile(metaFile, JSON.stringify(info));
  }

  await fs.mkdir(path.join(DIST, 'img'), { recursive: true });
  await Promise.all([
    fs.copyFile(path.join(CACHE, names.thumb), path.join(DIST, 'img', names.thumb)),
    fs.copyFile(path.join(CACHE, names.large), path.join(DIST, 'img', names.large)),
  ]);
  return { thumb: `img/${names.thumb}`, large: `img/${names.large}`, ...info };
}

/* ---------- 掃描作品 ---------- */

const isCoverName = (parsed) => parsed.num === 0 || /^(cover|封面)$/i.test(parsed.rest);

function normalizeDescription(desc) {
  if (Array.isArray(desc)) return desc.map((s) => String(s).trim()).filter(Boolean);
  if (typeof desc === 'string') return desc.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean);
  return [];
}

function slugify(s) {
  return String(s).trim().replace(/[\s/\\?#%&<>"']+/g, '-').replace(/^-+|-+$/g, '');
}

async function scanProjects() {
  if (!existsSync(PHOTOS)) fail('找不到 photos/ 資料夾。請在專案根目錄建立 photos/，每個作品一個子資料夾。');

  const dirs = (await fs.readdir(PHOTOS, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_'))
    .map((d) => d.name)
    .sort(compareOrdered);

  const projects = [];
  const usedSlugs = new Set();

  for (const dirName of dirs) {
    const dir = path.join(PHOTOS, dirName);
    const metaPath = path.join(dir, 'project.json');
    if (!existsSync(metaPath)) {
      warn(`photos/${dirName}/ 缺少 project.json，已略過這個資料夾。`);
      continue;
    }
    const meta = await readJson(metaPath, `作品資料 photos/${dirName}/project.json`);
    if (meta.draft === true) {
      console.log(`   略過草稿：${dirName}`);
      continue;
    }

    const { num, rest } = parseOrdered(dirName);
    if (!meta.title) {
      warn(`photos/${dirName}/project.json 沒有填 title，暫時以資料夾名稱「${rest}」代替。`);
    }

    let slug = slugify(meta.slug || rest || dirName);
    if (!slug) slug = `project-${num ?? projects.length + 1}`;
    let n = 2;
    const baseSlug = slug;
    while (usedSlugs.has(slug)) slug = `${baseSlug}-${n++}`;
    usedSlugs.add(slug);

    // 圖片
    const files = (await fs.readdir(dir, { withFileTypes: true })).filter((f) => f.isFile() && !f.name.startsWith('.'));
    const imageFiles = [];
    for (const f of files) {
      const ext = path.extname(f.name).toLowerCase();
      if (IMG_EXT.has(ext)) imageFiles.push(f.name);
      else if (UNSUPPORTED_EXT.has(ext)) warn(`photos/${dirName}/${f.name} 的格式 (${ext}) 不支援，請先轉成 JPG / PNG / WebP。`);
    }
    imageFiles.sort(compareOrdered);
    if (imageFiles.length === 0) {
      warn(`photos/${dirName}/ 裡沒有圖片，已略過。`);
      continue;
    }

    const toItem = (fileName) => {
      const parsed = parseOrdered(path.basename(fileName, path.extname(fileName)));
      return { fileName, caption: isCoverName(parsed) ? '' : parsed.rest, isCover: isCoverName(parsed) };
    };
    const items = imageFiles.map(toItem);
    const coverItem = items.find((i) => i.isCover) || items[0];
    let galleryItems = items.filter((i) => i !== coverItem || !coverItem.isCover);
    if (galleryItems.length === 0) galleryItems = [coverItem];

    projects.push({
      _order: num,
      _dir: dir,
      slug,
      title: String(meta.title || rest),
      subtitle: String(meta.subtitle || ''),
      style: String(meta.style || ''),
      location: String(meta.location || ''),
      area: String(meta.area || ''),
      year: String(meta.year || ''),
      description: normalizeDescription(meta.description),
      _coverItem: coverItem,
      _galleryItems: galleryItems,
    });
  }

  // 圖片處理（平行 4 張）
  const jobs = [];
  for (const p of projects) {
    jobs.push({ p, kind: 'cover', item: p._coverItem });
    p._galleryItems.forEach((item, i) => jobs.push({ p, kind: 'gallery', item, i }));
  }
  await mapLimit(jobs, 4, async (job) => {
    const abs = path.join(job.p._dir, job.item.fileName);
    try {
      job.result = await processImage(abs);
    } catch (e) {
      warn(`${rel(abs)} 無法處理（${e.message}），已略過這張圖。`);
      job.result = null;
    }
  });

  const out = [];
  for (const p of projects) {
    const coverJob = jobs.find((j) => j.p === p && j.kind === 'cover');
    const gallery = jobs
      .filter((j) => j.p === p && j.kind === 'gallery' && j.result)
      .map((j) => ({ ...j.result, caption: j.item.caption }));
    const cover = coverJob.result || gallery[0];
    if (!cover || gallery.length === 0) {
      warn(`photos/${path.basename(p._dir)}/ 沒有可用的圖片，已略過。`);
      continue;
    }
    const { _order, _dir, _coverItem, _galleryItems, ...pub } = p;
    out.push({ ...pub, cover, gallery });
  }
  return out;
}

/* ---------- 主流程 ---------- */

async function main() {
  const t0 = Date.now();
  console.log('🔨 開始建置…');

  const site = await readJson(P('site.json'), '網站設定 site.json');
  if (!site.brand?.zh) fail('site.json 缺少 brand.zh（品牌中文名稱）。');
  const domain = String(site.domain || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  await loadSharp();
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  let projects = await scanProjects();
  if (site.projectsPage?.order === 'desc') projects = projects.reverse();

  // CSS
  const twBin = P('node_modules', '.bin', process.platform === 'win32' ? 'tailwindcss.cmd' : 'tailwindcss');
  if (!existsSync(twBin)) fail('找不到 Tailwind CSS。請先在專案資料夾執行：npm install');
  const tw = spawnSync(twBin, ['-i', P('src', 'tailwind.css'), '-o', P('dist', 'style.css'), '--minify'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (tw.status !== 0) fail(`Tailwind 編譯失敗：\n${tw.stderr || tw.stdout}`);

  // 靜態檔
  await fs.copyFile(P('src', 'app.js'), P('dist', 'app.js'));
  await fs.copyFile(P('src', 'custom.css'), P('dist', 'custom.css'));
  if (existsSync(P('assets'))) await fs.cp(P('assets'), P('dist', 'assets'), { recursive: true });

  const hashOf = async (f) => sha1(await fs.readFile(P('dist', f))).slice(0, 8);
  const [vStyle, vCustom, vApp] = await Promise.all([hashOf('style.css'), hashOf('custom.css'), hashOf('app.js')]);

  // <head> 內容
  const abs = (p) => (/^https?:\/\//i.test(p) ? p : `https://${domain}/${String(p).replace(/^\//, '')}`);
  const title = site.seo?.title || `${site.brand.zh} ${site.brand.en || ''}`.trim();
  const description = site.seo?.description || '';
  const ogImageRaw = site.seo?.ogImage || projects[0]?.cover?.large || '';
  const head = [
    `<title>${escAttr(title)}</title>`,
    `<meta name="description" content="${escAttr(description)}" />`,
    `<meta name="theme-color" content="#FAF9F6" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="zh_TW" />`,
    `<meta property="og:site_name" content="${escAttr(site.brand.zh)}" />`,
    `<meta property="og:title" content="${escAttr(title)}" />`,
    `<meta property="og:description" content="${escAttr(description)}" />`,
  ];
  if (domain) {
    head.push(`<link rel="canonical" href="https://${domain}/" />`);
    head.push(`<meta property="og:url" content="https://${domain}/" />`);
    if (ogImageRaw) {
      head.push(`<meta property="og:image" content="${escAttr(abs(ogImageRaw))}" />`);
      head.push(`<meta name="twitter:card" content="summary_large_image" />`);
    }
  } else if (ogImageRaw) {
    warn('site.json 的 domain 還是空的：分享預覽圖與 canonical 網址需要填入網域才會產生。');
  }
  const c = site.contact || {};
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'HomeAndConstructionBusiness',
    name: `${site.brand.zh} ${site.brand.en || ''}`.trim(),
    description,
    ...(domain ? { url: `https://${domain}/` } : {}),
    ...(c.phone ? { telephone: c.phone } : {}),
    ...(c.email ? { email: c.email } : {}),
    ...(c.address ? { address: { '@type': 'PostalAddress', streetAddress: c.address, addressCountry: 'TW' } } : {}),
  };
  head.push(`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);

  const styles = [
    `<link rel="stylesheet" href="style.css?v=${vStyle}" />`,
    `<link rel="stylesheet" href="custom.css?v=${vCustom}" />`,
  ].join('\n  ');

  const payload = JSON.stringify({ site, projects }).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  const dataScript = `<script type="application/json" id="site-data">${payload}</script>\n  <script src="app.js?v=${vApp}" defer></script>`;

  let html = await fs.readFile(P('src', 'index.html'), 'utf8');
  for (const token of ['<!--@HEAD-->', '<!--@STYLES-->', '<!--@DATA-->']) {
    if (!html.includes(token)) fail(`src/index.html 缺少 ${token} 標記，請勿刪除。`);
  }
  html = html.replace('<!--@HEAD-->', () => head.join('\n  ')).replace('<!--@STYLES-->', () => styles).replace('<!--@DATA-->', () => dataScript);
  await fs.writeFile(P('dist', 'index.html'), html);

  // 其他檔案
  await fs.writeFile(P('dist', 'robots.txt'), 'User-agent: *\nAllow: /\n');
  await fs.writeFile(
    P('dist', '404.html'),
    `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>找不到頁面｜${escAttr(site.brand.zh)}</title>` +
      `<style>body{font-family:system-ui,sans-serif;background:#FAF9F6;color:#2C2C2C;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center}a{color:#8C735B}</style></head>` +
      `<body><div><h1 style="font-weight:500">找不到這個頁面</h1><p><a href="/">回到首頁</a></p></div></body></html>`
  );
  if (domain) await fs.writeFile(P('dist', 'CNAME'), `${domain}\n`);

  // 統計
  const imgCount = imageJobs.size;
  let distBytes = 0;
  const walk = async (d) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) await walk(f);
      else distBytes += (await fs.stat(f)).size;
    }
  };
  await walk(DIST);

  console.log(`\n✅ 建置完成（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
  console.log(`   作品 ${projects.length} 件｜圖片 ${imgCount} 張｜輸出 ${(distBytes / 1048576).toFixed(1)} MB → dist/`);
  if (warnings.length) console.log(`   ⚠️  共 ${warnings.length} 則提醒，請往上查看。`);
}

main().catch((e) => fail(`建置時發生未預期的錯誤：\n${e.stack || e}`));
