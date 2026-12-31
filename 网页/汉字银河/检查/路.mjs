// 检查工具共用的：数据在哪、结果写到哪、浏览器在哪
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process';
export const HERE = path.dirname(fileURLToPath(import.meta.url)), PAGE = path.dirname(HERE);
export const OUT = process.env.HZ_OUT || path.join(os.tmpdir(), '汉字银河检查'); fs.mkdirSync(OUT, { recursive: true });
export const read = f => JSON.parse(fs.readFileSync(path.join(PAGE, f), 'utf8'));
export const rows = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('\t')) : [];

/* 无界面的 Chromium。HZ_BROWSER（默认 ~/.cache/hanzi-browser）里放 node_modules/playwright-core，系统缺的库放在 libs/；浏览器本身用 playwright 装的那一份 */
export async function chrome() {
  const D = process.env.HZ_BROWSER || path.join(os.homedir(), '.cache', 'hanzi-browser'), { chromium } = createRequire(D + '/')('playwright-core');
  const C = path.join(os.homedir(), '.cache', 'ms-playwright'), dir = fs.existsSync(C) && fs.readdirSync(C).filter(d => d.startsWith('chromium_headless_shell-')).sort().pop(), sub = dir && fs.readdirSync(path.join(C, dir)).find(d => d.startsWith('chrome-headless-shell'));
  const executablePath = process.env.CHROME || (sub && path.join(C, dir, sub, 'chrome-headless-shell'));
  return chromium.launch({ executablePath, env: { ...process.env, LD_LIBRARY_PATH: [path.join(D, 'libs'), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') }, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] });
}

/* 一道检查分成两半同时跑，合起来，去掉 看过不改.txt 里已经看过的，按增益从大到小写进 OUT/<名>.txt */
export async function halves(self, 名, 类) {
  await Promise.all([0, 1].map(k => new Promise((ok, no) => spawn(process.execPath, [self, String(k), '2'], { stdio: 'inherit' }).on('exit', c => c ? no(new Error(名 + ' 没跑完')) : ok()))));
  const seen = new Set(rows(path.join(HERE, '看过不改.txt')).filter(r => r[0] === 类).map(r => r.slice(1).join())), all = [0, 1].flatMap(k => rows(path.join(OUT, `${名}-${k}.txt`))).sort((a, b) => b[0] - a[0]), left = all.filter(r => !seen.has(r.slice(1, 4).join()));
  const F = path.join(OUT, 名 + '.txt'); fs.writeFileSync(F, left.map(r => r.join('\t')).join('\n') + '\n'); console.log(`报出 ${all.length} 处，其中看过、不用改的 ${all.length - left.length} 处；没看过的 ${left.length} 处写进 ${F}`);
}
