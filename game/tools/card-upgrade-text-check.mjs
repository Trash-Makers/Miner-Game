// 锻造卡面自检：每张能锻造的牌（v3 + v4）都要有改好数字的整句 upText，
// 而且右边新出现的数字都得能在 up 数据里找到（防止文案和实际数值对不上）。
// 用法：node tools/card-upgrade-text-check.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V3 = require(path.join(root, 'miner-build-v3.js'));
globalThis.MinerBuildV3 = V3;
const V4 = require(path.join(root, 'miner-build-v4.js'));
V4.install?.();

const nums = text => (String(text).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
const flat = (v, out = []) => {
  if (typeof v === 'number') out.push(v);
  else if (v && typeof v === 'object') Object.values(v).forEach(x => flat(x, out));
  return out;
};
const close = (a, b) => Math.abs(a - b) < 1e-6;

let fail = 0, checked = 0;
const bad = (id, msg) => { fail++; console.log(`✗ ${id}: ${msg}`); };
const warn = [];
for (const [id, card] of Object.entries(V3.CARDS)) {
  if (!card.up) continue;
  checked++;
  const before = V3.cardData(id), after = V3.cardData(id, true);
  if (!card.upText) { bad(id, '没有 upText'); continue; }
  if (after.text !== card.upText) bad(id, 'cardData(id, true).text 没用 upText');
  if (/[（(]\+[：:]/.test(after.text)) bad(id, `upText 里还有「（+：」提示：${after.text}`);
  if (/[（(]\+[：:]/.test(before.plainText)) bad(id, `plainText 没去掉提示：${before.plainText}`);
  if (after.text === before.plainText && after.cost === before.cost) bad(id, '锻造前后卡面和费用完全一样');
  // 原句末尾提示里的数字都要出现在 upText 里
  const hint = card.text.match(/[（(]\+[：:]([^（()）]*)[）)]\s*$/)?.[1];
  // 「N 费」是费用，卡面左上另外显示，核对 cost 即可
  const costHint = hint?.match(/(\d+)\s*费/);
  if (costHint && after.cost !== Number(costHint[1])) bad(id, `提示说 ${costHint[1]} 费，实际 ${after.cost}`);
  const hintRest = hint?.replace(/\d+\s*费/, '');
  if (hintRest) for (const n of nums(hintRest)) if (!nums(after.text).some(m => close(m, n))) bad(id, `提示里的 ${n} 没写进 upText：${after.text}`);
  // upText 里新出现的数字都要能在 up 数据里找到（原值、×100 百分比、或「每 10 金 x%」的 ×1000）
  const upNums = flat(card.up);
  const fresh = nums(after.text).filter(n => !nums(before.plainText).some(m => close(m, n)));
  for (const n of fresh) {
    if (!upNums.some(u => close(u, n) || close(u * 100, n) || close(u * 1000, n))) bad(id, `新数字 ${n} 在 up 数据里找不到：${JSON.stringify(card.up)}`);
  }
  // 反查：up 里改了的数字没在 upText 里出现的，列出来人工看
  const { cost, ...rest } = card.up;
  for (const u of flat(rest)) {
    if (!nums(after.text).some(n => close(n, u) || close(n, u * 100) || close(n, u * 1000))) warn.push(`${id}: up 里的 ${u} 没在卡面出现（${after.text}）`);
  }
}

// 锻炉右边的标绿：从 UI 文件里取出 highlightUpgrade 跑几张
const ui = readFileSync(path.join(root, 'ui-v5/miner-ui-v5.js'), 'utf8');
const src = ui.match(/function highlightUpgrade\([\s\S]*?\n  }\n/)?.[0];
if (!src) bad('ui', '找不到 highlightUpgrade');
else {
  const highlightUpgrade = new Function(`${src}; return highlightUpgrade;`)();
  const show = id => {
    const b = V3.cardData(id), a = V3.cardData(id, true);
    return highlightUpgrade(`${b.cost} 矿能 · ${b.plainText}`, `${a.cost} 矿能 · ${a.text}`);
  };
  const blood = show('h_bloodpact');
  console.log('血契+ 右边：', blood);
  if (!blood.includes('<span class="ui5-up"><b>6</b></span>') || !blood.includes('<b>+100%</b>')) bad('h_bloodpact', '右边没把 6 / +100% 标出来');
  if (blood.includes('<span class="ui5-up"><b>40%</b>')) bad('h_bloodpact', '没变的 40% 也被标了');
  const prime = show('h_prime');
  console.log('蓄力+ 右边：', prime);
  if (!/ui5-up"><b>\+90%<\/b>/.test(prime)) bad('h_prime', '右边没把 +90% 标出来');
  const bearing = show('h_bearing');
  console.log('承重+ 右边：', bearing);
  if (!/^<span class="ui5-up"><b>0<\/b><\/span>/.test(bearing)) bad('h_bearing', '只降费的牌没把费用标出来');
  // 一张不变的文字不应该被标
  const same = highlightUpgrade('1 矿能 · 获得 10 灯罩', '1 矿能 · 获得 10 灯罩');
  if (same.includes('ui5-up')) bad('ui', '相同文字被标绿');
}

if (warn.length) console.log(`\n人工看（${warn.length}）：\n  ` + warn.join('\n  '));
console.log(`\n${checked} 张可锻造牌，${fail ? `${fail} 处不通过` : '全部通过'}`);
process.exit(fail ? 1 : 0);
