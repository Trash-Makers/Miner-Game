# Miner-Game
多人黄金矿工肉鸽游戏 - Gold Miner Roguelike

## 目录

- `game/`：当前完整可玩版本，和公网试玩跑的是同一份代码。
- `prototype/`：最早的单文件原型（灯油版）。
- `ui-kit/`、`docs/`：早期 UI 套件和设计文档。

## 运行

需要 Node 22 或更高版本。

```
cd game
npm ci
npm start
```

默认地址是 http://127.0.0.1:35633 ，可以用环境变量 `PORT` 改端口。开两个浏览器窗口，一个建房、一个输入六位房间码，就能联机。

## 当前版本：装备 v4（2026-11-24）

- 被动装备架：按章节 4/5/6 格，主动牌 2 格，花矿能重掷（0.5 起，每次 +0.5，最高 2）。
- 4 个职业各 3 个流派，每派 12 件，另有 17 件无色装备（赌博 9、纯收益 8）。
- 地图杂物和小动物：骷髅、骨堆、碎石、锈镐头、旧矿灯，鼹鼠、衔钻鼹、穴蟹、萤虫、甲虫。
- 炉心引魂流可以把它们召成骸工、萤灵、鼹仆、蟹卫。
- UI v5 像素风界面，以及重掷、赌博、杂物、召魂、记债音效。

设计文档在 `game/miner-build-v4-design.md`。

## 自检

```
cd game
node tools/build-v4-test.mjs "$PWD"
node tools/build-v4-integration-check.mjs
node tools/build-v4-online-check.mjs
```
