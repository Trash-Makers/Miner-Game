deepclaw-pixel-12.woff2 是 Fusion Pixel Font（TakWolf，SIL OFL-1.1）12px Proportional SC 的子集，
来源 npm 包 @fontsource/fusion-pixel-12px-proportional-sc@5.3.0（fusion-pixel-12px-proportional-sc-latin-400-normal.woff2，31345 字）。
按 OFL 要求，修改版（子集）不能沿用保留字体名，所以字族名改成 DeepClaw Pixel。OFL.txt 必须随字体一起发布。
用法：font-size 必须是 12px × 整数倍（12/24/36），否则会糊。画布里的字也用它（index.html 的 CANVAS_FONT）。

2026-11-24 重做子集（claude）：
- 子集 = 旧子集全部字符 + 游戏源码里出现的所有字符 + GB2312 全部 6763 个汉字（一级 + 二级）。补上了旧子集缺的 骷 髅 骰 镖 ⇒ ⇧ ▶ ◀。
- 原字体没有的 − ≥ ≈ ⚡ 〰 五个符号，按同样的 12 格像素网格手画后加进去（每像素 100 单位）。
- 字体名表和 CFF 名称沿用上一版：DeepClaw Pixel / DeepClawPixel-12-Regular。
- 源码里的 emoji（🔥💎 等）只出现在没显示的数据字段里，没收进字体。
- 自检：tools/ui/glyph-check.py 列出源码用到但字体里没有的字符（python3 tools/ui/glyph-check.py .）；tools/ui/ui-audit.py 按窗口尺寸走一遍各界面，截图并报告糊字、溢出和非像素字体。
