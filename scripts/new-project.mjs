#!/usr/bin/env node
/**
 * 新增作品資料夾：
 *   npm run new -- 作品名稱
 *
 * 會在 photos/ 下建立「下一個序號-作品名稱」資料夾與 project.json 範本。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHOTOS = path.join(ROOT, 'photos');

const rawName = process.argv.slice(2).join(' ').trim();
if (!rawName) {
  console.error('請提供作品名稱，例如：npm run new -- 光影之家');
  process.exit(1);
}
const name = rawName.replace(/[\\/:*?"<>|]+/g, '').trim();
if (!name) {
  console.error('作品名稱不可只包含特殊符號。');
  process.exit(1);
}

fs.mkdirSync(PHOTOS, { recursive: true });
const nums = fs
  .readdirSync(PHOTOS, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name.match(/^(\d+)/))
  .filter(Boolean)
  .map((m) => Number(m[1]));
const next = (nums.length ? Math.max(...nums) : 0) + 1;
const folder = `${String(next).padStart(2, '0')}-${name}`;
const dir = path.join(PHOTOS, folder);

if (fs.existsSync(dir)) {
  console.error(`資料夾已存在：photos/${folder}`);
  process.exit(1);
}
fs.mkdirSync(dir);

const template = {
  draft: false,
  title: name,
  subtitle: '',
  location: '',
  area: '',
  year: String(new Date().getFullYear()),
  description: ['第一段設計理念。', '第二段設計理念。'],
};
fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(template, null, 2) + '\n');

console.log(`✅ 已建立 photos/${folder}/`);
console.log('   接著：');
console.log('   1. 把照片放進這個資料夾（00-cover.jpg 為封面，01-客廳.jpg、02-餐廚.jpg… 為相簿，檔名就是圖說）');
console.log('   2. 編輯 project.json 填入文字（還沒準備好可把 draft 改成 true，網站就不會顯示）');
console.log('   3. 提交並推送到 GitHub，網站會自動更新');
