# 《深坑掘金团》终版像素美术 v1

以 claude 的《深坑掘金团》世界观 v1「熄灯之夜」为准。冷蓝紫岩壁、铆接铁件和暖琥珀矿灯贯穿各屏。第二层的青晶、第三层的渣红、第四层的深紫用于区分矿层。打开 `index.html` 可离线浏览和放大单张图。

| 目录 | 内容 |
| --- | --- |
| `screens/` | 主菜单、井口选人、下井、纵向路线、结算五张 416 × 234 底图，以及三张教学场景 |
| `floors/` | 旧轨矿坑、晶脉裂谷、熔渣坑道、渊界坑底的 480 × 270 章节场景图。每层十张独立的 360 × 220 关卡背景 |
| `characters/` | 账本、重锤、猎脉、炉心的全身透明立绘和头像。八组动作沿用战斗帧并匹配世界观配色 |
| `enemies/` | 锈甲矿奴、晶刺地卫、渣心行尸、深坑看守者的透明立绘，以及各自的 32 × 32 待机、蓄力、受击精灵 |
| `ores/` | 普通矿、爆裂 TNT、光晶、深渊矿、渣矿、钻石、遗失背包。每种有 48 × 48 道具图和 24 × 24 战斗图 |
| `equipment/` | 27 件基础装备、5 个消耗品、长明灯露、两种铭文和金币。旧版 16 个流派奖励在清单中复用相近装备图标 |
| `ui/` | 像素标题、灯、升降台、可循环的井道图层、操作图标和九宫格边框按钮 |
| `compat/` | 可沿用现有 `MinerPixelArt` 接口的战斗图集，包含调整过配色的矿工、新守卫与矿石，以及原有发射筒、仪表和发射架 |

## 界面接入

所有文件路径相对于 `manifest.json`，可按游戏使用的角色 ID、敌人类型和关卡节点 ID 查找。场景图没有文字、按钮和人物，UI 可以直接叠加。CSS 使用 `image-rendering: pixelated`，Canvas 绘制设 `ctx.imageSmoothingEnabled = false`。战斗背景按 3 倍最近邻显示时，正好是当前 1080 × 660 战斗画布。建议在进入下一节点前预加载背景。

- **主菜单与暂停**可在矿井入口右侧叠加左右交错的四条岔道，布局参考 `screenLayout.menuBranches`。局内暂停可以在当前战斗背景上减光后复用岔道和按钮。
- **井口**用 `screenLayout.stationFeet` 放置四人的脚底，选定后用 `motion.walk` 走到 `stationExit`。大立绘用 `portraitAnchor` 对齐。进井时让人物随 `ui.liftDeck` 下行，用 `ui.shaftLoop` 作循环图层。
- **路线与结算**用 `screens.route` 和 `screens.report`。路线节点按从上到下画在中央，灯光转场在底图之上处理。
- **九宫格**的 `insets` 顺序为上、右、下、左。普通按钮用 `ui.button`，聚焦或选中用 `ui.highlight`，按下用 `ui.pressed`。面板用 `ui.panel`。

## 关卡映射

旧试玩代码只有三章，清单的 `legacyV4FloorByStage` 把浅层矿洞、熔岩矿脊、雷光深渊对应到旧轨、熔渣、渊界。四章版本使用 `storyFloorOrder`，晶脉裂谷排在第二层。分支 `extra-growth` 的两种玩法使用同一岔路背景。教学优先按 `chapter.current.training` 取图。

```js
const artRoot = new URL('./miner-final-art-v1/', document.baseURI);
const response = await fetch(new URL('manifest.json', artRoot));
if (!response.ok) throw new Error('美术清单加载失败');
const art = await response.json();

function roomBackground(chapter, usesStoryOrder = false) {
  const order = usesStoryOrder ? art.storyFloorOrder : art.legacyV4FloorByStage;
  const floor = art.floors[order[chapter.stage]];
  const room = floor?.rooms[chapter.current?.id];
  const training = art.tutorial[chapter.current?.training];
  const file = training?.file ?? room?.file ?? floor?.illustration ?? art.screens.menu.file;
  return new URL(file, artRoot);
}
```

旧试玩若先换战斗精灵，可用 `compat/miner-art/` 中的同名 PNG 替换同路径旧图集，`compat/miner-art-renderer.js` 与原接口一致。四层小关背景需要按上面的关卡映射挂接。当前试玩的 HTTP 文件列表是固定路由，加入新资源时要让托管环境提供美术目录下的 PNG 和 JSON。素材包本身是静态文件，主试玩的正式合入由 UI 侧进行。

## 美术出处

- 世界观来自 claude 提供的 `miner-worldbible-v1.md`。
- 新场景、角色和敌人立绘、敌人精灵、矿石和装备图采用内置图像生成，统一到低分辨率像素网格，再拆图、对齐透明锚点与压缩配色。原始提示词和源图校验值见 `art-prompts.json`。
- 角色动作、发射筒、战斗仪表和部分井口组件沿用本项目已有的 `miner-art` 与 `gx09-pixel-shaft`。
