# 深坑掘金团战斗像素资产

整合版用 Node.js 22 或以上版本运行。解压到独立目录，在该目录运行 `npm ci` 和 `npm start`，打开 `http://127.0.0.1:35633`。需要并行运行其他版本时，可用 `PORT=35634 npm start`。

## 合入 Canvas UI

将 `miner-art/` 和 `miner-art-renderer.js` 放到项目根目录。将 `battle-art.patch` 中的 `index.html` 和 `miner-server.mjs` 改动合入当前版本。补丁以已上线的 v4 试玩为基线。若 HTML 已重构，请合并渲染与资源路由部分，并沿用当前的 UI 引入和按钮事件。

游戏外 Canvas 可以通过 `await window.MinerPixelArt.ready` 复用图集。绘制前把 `ctx.imageSmoothingEnabled` 设为 `false`。示例：

```js
const art = await window.MinerPixelArt.ready;
art.actor(ctx, 'scout', 'idle', elapsedMs, prefersReducedMotion, x, y, 2);
art.sprite(ctx, art.manifest.ores.crystal, x, y, 48, 48);
art.meter(ctx, 'oil', x, y, 52, currentOil / maximumOil, currentOil <= 35);
```

## 图集格式

`manifest.json` 的裁切矩形按 `[x, y, width, height]` 记录。资源路径相对于清单。帧时长为毫秒。每个职业都包含待机、出钩、回收、受击、收矿、胜利、倒地及救援移动。角色绘制区为两个 24 像素格见方。战斗中以 2× 显示。角色的动作锚点随清单提供。

| 素材 | 清单字段 |
| --- | --- |
| 账本、重锤、猎脉、炉心 | `miners.{ledger,hammer,scout,keeper}.{idle,cast,reel,hit,collect,victory,down,walk}` |
| 枪膛转轴、筒口与后坐 | `launcher.{idle,aim,recoil,load}` |
| 金矿、雷晶、秘金、TNT、矿渣、钻石、袋子 | `ores.{common,crystal,abyss,tnt,slag,diamond,bag}` |
| 灯油与敌人血量 | `meters.{oil,hp}` 下的框体、填充及图框内边距 |
| 三章洞壁、支架、吊索 | `backgrounds[0..2].{back,front}` |
| 怪物、蓄力与受击 | `guards.{melee,ranged,elite,boss}.{idle,windup,hit}` |
| 关键信号、升降台及发射架 | `icons`、`deck`、`stand` |

发射筒 `origin` 是精灵左侧中心，`muzzle` 是筒口。游戏端从原有钩爪停泊点反算筒口，收回时与钩背衔接。联机端从现有快照推导角色状态，角色动画时间由本地表现层维护。血量、灯油、锁定和矿石继续读取原游戏数据。

图集源文件为 `draw-assets.py`，安装 Pillow 后运行 `python3 miner-art/draw-assets.py` 可重建全部 PNG 和清单。实现参考了 sts2-web 将规则与表现独立组织的方式，图形由此包的绘制源文件生成。 [参考仓库](https://github.com/ZIHAOLIUHUSTER/sts2-web)
