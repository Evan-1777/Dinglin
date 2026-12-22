# 01 视觉基础、低边框材质与胶囊控件

本文件定义的全部 CSS 变量均由 `tokens/base.json` 与 `tokens/themes/*.json` 经统一扁平化公式编译生成：**路径各段 `camelCase` 转 `kebab-case`，以 `-` 连接并加 `--ui-` 前缀**（例如 `surface.interactiveHover` → `--ui-surface-interactive-hover`）。

## 1. 排版与字体分发

- **默认字体栈**（`tokens/base.json` 为唯一来源，主题文件不设 `font` 键）：
  - 正文 `--ui-font-sans` 与标题 `--ui-font-display` 统一以 `"Google Sans Flex", "HarmonyOS Sans SC"` 为默认首选，附系统无衬线回退。
  - 代码与等宽读数使用 `--ui-font-mono`（`"JetBrains Mono"` + 等宽回退）。
- **字号、行高与字重阶梯**：
  - 字号：`--ui-font-size-xs`（`12px`）、`--ui-font-size-sm`（`13px`）、`--ui-font-size-md`（`14px`）、`--ui-font-size-lg`（`16px`）、`--ui-font-size-xl`（`20px`）、`--ui-font-size-2xl`（`28px`）。
  - 行高：`--ui-font-line-height-tight`（`1.2`）、`--ui-font-line-height-snug`（`1.35`）、`--ui-font-line-height-normal`（`1.5`）、`--ui-font-line-height-relaxed`（`1.65`）。
  - 字重：`--ui-font-weight-regular`（`400`）、`--ui-font-weight-medium`（`500`）、`--ui-font-weight-semibold`（`600`）、`--ui-font-weight-bold`（`700`）。
- **等宽数字**：数值读数、表格数值列、时间码与价格必须声明 `font-variant-numeric: tabular-nums`。
- **字体覆写钩子**：仅允许通过以下 CSS 变量覆写默认字体：
  - `--ui-override-font-sans`
  - `--ui-override-font-display`
  - `--ui-override-font-mono`
- **工程加载策略（严禁内嵌整包二进制）**：
  - 导出规范包不含字体二进制文件，避免数 MB 中文字体膨胀规范包。
  - 下游项目按需加载：英文 `Google Sans Flex` 使用可变字体 `woff2`；中文 `HarmonyOS Sans SC` 必须采用按 `unicode-range` 切分的子集分包按需加载，并配置 `font-display: swap`，禁止整包直出阻塞个人 VPS 与移动端首屏。

## 2. 统一圆角与间距刻度

- **双风格共享圆角**：
  - `--ui-radius-ctrl`：`8px`（按钮、输入框、菜单项、常规交互块）
  - `--ui-radius-card`：`12px`（独立工作区、分组容器、卡片与浮层）
  - `--ui-radius-pill`：`9999px`（胶囊滑块、滑动胶囊切换器、徽标）
- **4px 基准间距**：`--ui-space-0`（`0px`）、`--ui-space-1`（`4px`）、`--ui-space-2`（`8px`）、`--ui-space-3`（`12px`）、`--ui-space-4`（`16px`）、`--ui-space-5`（`20px`）、`--ui-space-6`（`24px`）、`--ui-space-8`（`32px`）、`--ui-space-10`（`40px`）、`--ui-space-12`（`48px`）、`--ui-space-16`（`64px`）。

## 3. 表面层级与结构线

两套风格均以 OKLCH 色彩空间构建清晰的 3.4%–4.2% 表面明度梯队（`mono` 为微冷中性 `hue 250`，`warm` 为纸感炭黑 `hue 56–76` + 陶土强调 `hue 44–50`）：

1. **留白分层**：优先用 `--ui-space-*` 划分组内与组间距离。
2. **表面明度差**：
   - `--ui-surface-canvas`：页面底层画布。
   - `--ui-surface-subtle`：轻度内嵌底色，用于无边框的次级分组。
   - `--ui-surface-panel`：独立面板。栏位随所属表面取色，避免单独上色。
   - `--ui-surface-elevated`：卡片、抬升表面与弹出层实底。
   - `--ui-surface-interactive-hover` / `--ui-surface-interactive-active`：悬停与按压态反馈。
3. **轻投影**：
   - `--ui-shadow-none`：静置区块与深色模式默认无投影。
   - `--ui-shadow-float`：仅浅色真正悬浮层使用轻投影，深色模式固定为 `none`。
4. **克制结构线**：
   - `--ui-border-subtle`：用于工作区边界、表头基准线或时间标尺等结构线。
   - `--ui-border-default` / `--ui-border-strong`：用于输入控件轮廓或需要强化边缘的浮层。
   - `--ui-border-focus`：键盘聚焦高亮。

## 4. 文本、强调色与状态语义

- **文本层级**：`--ui-text-primary`、`--ui-text-secondary`、`--ui-text-muted`、`--ui-text-inverse`。
- **强调色与单一覆写入口**：
  - 语义变量：`--ui-accent-solid`、`--ui-accent-hover`、`--ui-accent-soft`、`--ui-accent-text`、`--ui-accent-contrast`。
  - 覆写钩子：`--ui-override-accent`（作用于 `solid`）、`--ui-override-accent-hover`、`--ui-override-accent-soft`、`--ui-override-accent-text`（未显式设置时回退至 `--ui-override-accent`）、`--ui-override-accent-contrast`。
- **状态四色**（各含 `fg` / `bg` / `border`）：
  - 成功：`--ui-status-success-fg` / `--ui-status-success-bg` / `--ui-status-success-border`
  - 警告：`--ui-status-warning-fg` / `--ui-status-warning-bg` / `--ui-status-warning-border`
  - 危险：`--ui-status-danger-fg` / `--ui-status-danger-bg` / `--ui-status-danger-border`
  - 信息：`--ui-status-info-fg` / `--ui-status-info-bg` / `--ui-status-info-border`
- **局部强制深色/反转表面**：
  - 在浅色主题下渲染全屏专注层、媒体播放器、灯箱等强制深色局部区域时，必须在覆盖层容器同步声明 `data-theme="<id>" data-appearance="dark"` 并添加 `.dark` 类名（以兼容自定义与工具类深色选择器），使 `--ui-accent-solid` 与 `--ui-accent-contrast` 自动成套切换；禁止在浅色上下文中混用浅色 `--ui-accent-contrast` 与自建暗底色。
  - 若项目在 `:root` 配置了浅色专属 `--ui-override-accent*`，须在该局部深色覆盖层选择器作用域内提供对应深色覆写，或将其置为 `initial`（触发 CSS 自定义属性无效值回退至深色默认色值），避免浅色覆写穿透继承且不误清全站深色覆写。

## 5. 浮层通透材质与实底降级

仅命令面板、模态弹窗、悬浮控制器与临时菜单按需使用通透材质：

- 背景：`--ui-glass-surface`；边线：`--ui-glass-border`；模糊：`backdrop-filter: blur(var(--ui-glass-blur))`。
- 降级策略：当浏览器满足 `@supports not (backdrop-filter: blur(1px))`、用户启用 `@media (prefers-reduced-transparency: reduce)` 或移动端 WebView 性能受限时，`tokens.css` 自动将 `--ui-glass-surface` 切换为 `--ui-glass-fallback-surface` 实底，保证深浅模式正文对比度稳定。

## 6. 动效、层级与图标

- **动效**：过渡时长严格控制在 `--ui-motion-duration-fast`（`150ms`）与 `--ui-motion-duration-normal`（`200ms`），缓动统一使用 `--ui-motion-easing-standard`；尊重 `@media (prefers-reduced-motion: reduce)` 关闭非必要位移与过渡。
- **层级**：`--ui-z-index-base`（`0`）、`--ui-z-index-sticky`（`100`）、`--ui-z-index-overlay`（`200`）、`--ui-z-index-modal`（`300`）、`--ui-z-index-popover`（`400`）、`--ui-z-index-tooltip`（`500`）。
- **线性图标**：默认 `--ui-icon-size-md`（`16px`），小号 `--ui-icon-size-sm`（`14px`），大号 `--ui-icon-size-lg`（`20px`），描边 `--ui-icon-stroke-width`（`1.75`）。
- **同角色一致**：跨页面、跨窗口复用同一控件的字号、图标、内距、圆角与状态反馈。常规紧凑按钮保持 `28–32px` 级。图标与文字行框居中对齐，文字和计数共用基线。空间变化时只调整排布和命中范围（见 `spec/02-layout.md` §4–5）。

## 7. 整体胶囊滑块与滑动胶囊切换器

### 整体胶囊滑块（PrecisionSlider）

禁止直接暴露未定制的原生 `<input type="range">` 默认轨道或外凸圆形/胶囊旋钮。

- **视觉尺寸**：外胶囊凹槽高 `--ui-slider-capsule-height`（`12px`）、内边距 `--ui-slider-capsule-padding`（`2px`）、圆角 `--ui-slider-radius`（`9999px`），底色 `--ui-control-track`。
- **填充条与微刻度**：槽内填充高 `--ui-slider-fill-height`（`8px`）、最小可见宽 `--ui-slider-fill-min-width`（`8px`），无外凸圆钮；支持单向（`0 → max`）与有符号双向零点填充（如 `-100 → 0 → +100`）。`--ui-control-detent` 微刻度必须与填充条置于 `padding: var(--ui-slider-capsule-padding)`（`2px`）内层的同一相对坐标系容器内，避免相对外槽定位产生 2px 偏移；当 `|value - defaultValue| < step / 2`（避免小数步长下如 `|0.2 - 0.3| < 0.1` 的 IEEE-754 浮点误判）时隐藏微刻度。
- **排布与重置**：标签与等宽读数分居上方两端，轨道居下，随所属编辑列伸缩。支持双击或点击读数重置为默认值。
- **聚焦**：键盘聚焦时外胶囊呈现 `--ui-control-focus-ring`。

### 滑动胶囊切换器（CapsuleTabs）

2–5 项的页面、视图或模式切换优先采用与胶囊滑块同源的滑动胶囊切换器，替代带边框的传统标签栏：

- **轨道**：圆角 `--ui-capsule-switcher-rail-radius`（`9999px`），内边距 `--ui-capsule-switcher-padding`（`2px`），底色统一使用 `--ui-control-track`，避免与所在容器同底色导致凹槽消失。
- **滑块**：槽内单个平滑位移的胶囊滑块，过渡时长 `--ui-capsule-switcher-slide-duration`（`200ms`），缓动 `--ui-motion-easing-standard`。默认优先**中性抬升滑块**：浅色模式使用 `--ui-surface-elevated`；深色模式因两套内置主题的 `--ui-surface-elevated` 明度低于 `--ui-control-track`，暂复用 `--ui-surface-interactive-active`（注：内置主题深色下该组合仅 `+3.5%` ΔL 且 `--ui-shadow-float` 为 `none`，需在深色视口核验可读性，偏弱时可辅以 `--ui-border-subtle` 细边）。仅在需要强强调且面积克制时选用 `--ui-accent-solid` + `--ui-accent-contrast`。
- **尺寸与对齐**：页面级项高 `--ui-capsule-switcher-item-height`（`32px`），加上下槽内边距后外高 `36px`。滑块与选中项共用槽内坐标，按实际位置和宽度对齐，重排后重新测量。
