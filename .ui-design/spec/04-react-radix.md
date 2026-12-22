# 04 React 与 Radix Themes 强制接入规范

正式 React Web 工程（含 Capacitor、WebView 桌面端）须让 Radix 与自定义控件共享语义 Token 和覆写入口。轻量原型与沙箱的适用边界见 `SKILL.md`。

## 1. 必选依赖与样式导入顺序

- **核心依赖**：`react`、`react-dom`、`@radix-ui/themes`、`lucide-react`（备选 `@phosphor-icons/react`，单项目内仅选一套图标库，禁止混用）。
- **强制导入顺序**（应用入口文件，如 `src/main.tsx`）：

```tsx
import '@radix-ui/themes/styles.css';
import './generated/tokens.css'; // 下游项目为规范包内的 tokens/tokens.css
import './styles/app.css';
```

必须先导入 `@radix-ui/themes/styles.css`，再导入 `tokens.css`，确保编译生成的 `.radix-themes` 桥接规则覆盖 Radix 默认色板变量。

## 2. `<Theme>` 接入与双模式属性同步

- 从 `tokens/radix-theme.json` 读取当前 `theme`（`mono` / `warm`）与 `appearance`（`light` / `dark`）对应的基线 props 传入 `<Theme>`。
- `mono` 基线固定为 `grayColor: "slate"`、`accentColor: "gray"`；`warm` 基线固定为 `grayColor: "sand"`、`accentColor: "bronze"`。禁止在业务组件上零散添加 `highContrast` 补丁修正主色偏灰问题，统一由 `tokens.css` 的桥接层把 `--accent-9` 等映射为高对比近黑/近白或陶土色。
- 切换主题与明暗时同步更新根节点 `document.documentElement`：
  - `data-theme="mono" | "warm"`
  - `data-appearance="light" | "dark"`（系统跟随时移除该属性或按需由 `@media (prefers-color-scheme: dark)` 生效）
  - 深色模式下同步切换 `.dark` 类名以兼容自定义选择器。
- 局部强制深色覆盖层需同步包裹 `<Theme appearance="dark">`，完整属性与 `:root` 覆写继承处理详见 `spec/01-foundations.md` §4。

## 3. Radix Themes 内部变量桥接清单

编译后的 `tokens.css` 在 `[data-theme="<id>"] .radix-themes, .radix-themes[data-theme="<id>"]` 作用域内建立以下映射（权重高于 Radix 默认 `[data-accent-color]`）：

| 语义 Token | Radix 内部变量 | 作用 |
|---|---|---|
| `--ui-surface-canvas` | `--color-background` | 页面主背景 |
| `--ui-surface-panel` | `--color-surface`、`--color-panel-solid` | 面板与组件容器底色 |
| `--ui-accent-solid` | `--accent-9`、`--accent-indicator`、`--accent-track` | 实心按钮、开关、进度轨道主色 |
| `--ui-accent-hover` | `--accent-10` | 主色悬停态 |
| `--ui-accent-text` | `--accent-11` | 强调色文字与链接 |
| `--ui-accent-soft` | `--accent-a3` | 浅强调选中底色 |
| `--ui-accent-contrast` | `--accent-contrast` | 实心主色前景字色 |
| `--ui-border-focus` | `--focus-8` | 焦点环颜色 |
| `--ui-font-sans` | `--default-font-family` | Radix 组件默认正文/UI 字体 |
| `--ui-font-mono` | `--code-font-family` | Radix 代码字体 |

## 4. 单一 CSS 覆写入口

下游 React 项目自定义品牌字体或强调色时，**仅允许通过 CSS 变量覆写**（不要并行修改 Radix `<Theme accentColor="...">` prop，避免双轨割裂）：

```css
:root {
  --ui-override-font-sans: "Custom Sans", "HarmonyOS Sans SC", sans-serif;
  --ui-override-accent: oklch(48% 0.14 250);
  --ui-override-accent-hover: oklch(42% 0.14 250);
  --ui-override-accent-soft: oklch(91% 0.04 250);
  --ui-override-accent-contrast: oklch(98.5% 0.004 250);
}
```

- `--ui-override-accent-text` 未显式设置时默认回退至 `--ui-override-accent`。
- `--ui-override-font-display` 与 `--ui-override-font-mono` 可按需单独覆盖。
- 字体加载遵守 `spec/01-foundations.md`：英文 `Google Sans Flex` 使用可变字体，中文 `HarmonyOS Sans SC` 使用按 `unicode-range` 切分的子集分包加载。

## 5. 组件变体与低边框约束

- 按 `spec/00-principles.md` §4 选择 `IconButton`（`lucide-react` + `aria-label`）或带短标签的 `Button`。补充说明用 `Tooltip`（`delayDuration={350}`）。
- 常规操作优先 `ghost` 或 `soft`，重复行内动作优先 `ghost`，主操作按需用 `solid`。检查负边距是否导致热区重叠。
- 按 `spec/01-foundations.md` §7 封装数值滑块和分段切换，可定制原生 `range` 与 Radix `SegmentedControl`。
- 分区、局部重排和触控遵循 `spec/02-layout.md`。容器宽度变化可用 CSS 容器查询或 `ResizeObserver` 响应。
