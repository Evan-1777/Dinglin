---
name: ui-design-mono
description: >-
  用于新建界面、给现有产品增加功能、调整或审查页面（简约黑白，v0.1.0）。
  指导功能归属、渐进式披露、跨端布局、控件与文案一致性，提供 React Web 及原生平台接入规范。
---

# UI 设计规范包（简约黑白 / `mono` · v0.1.0）

本规范包可解压至 `.agents/skills/ui-design-mono/` 作为 Agent Skill 自动加载，也可解压至项目 `.ui-spec/` 目录由项目规则文件显式引用。

## 1. 开始设计

先读 `spec/00-principles.md`。新建和改动都先确定任务、对象、频率与现有入口，再选组件。新增常驻入口前确认其必要性。保留留白和紧凑尺度，沿用同类控件与反馈。

按任务读取下列规范，所有色彩、圆角和间距取自包内语义 Token。

| 涉及内容 | 读取 |
|---|---|
| 应用外壳、工作区、侧栏收展、设置分组、响应式布局与热区 | `spec/02-layout.md` |
| 字体、表面层级、图标尺寸、动效与胶囊控件 | `spec/01-foundations.md` |
| 状态反馈、文案删减、校验与确认 | `spec/03-states-and-copy.md` |

## 2. 平台接入

- Flutter、React Native 与原生桌面端按 `spec/05-non-react-guide.md` 映射 `tokens/tokens.json`，不绑定 Web 组件库。
- React Web（含 Capacitor、WebView 桌面端）使用 `lucide-react`（备选 `@phosphor-icons/react`，单项目只选一套）。无第三方 UI 库的轻量原型或沙箱可直接用 `tokens/tokens.css`。

正式 React Web 交付按 `spec/04-react-radix.md` 接入 `@radix-ui/themes`，遵循以下导入顺序。

```tsx
import '@radix-ui/themes/styles.css';
import './path/to/tokens/tokens.css';
import './styles/app.css';
```

- 从 `tokens/radix-theme.json` 读取基线 `<Theme>` props（`mono`: gray=`slate` accent=`gray`），并在根节点同步 `data-theme`、`data-appearance` 与 `.dark`。
- **单一 CSS 覆写入口**：仅允许通过 `--ui-override-font-*` 与 `--ui-override-accent*` 调整字体和可选强调色；不要并行修改 Radix `accentColor` prop。

## 3. 交付

按 `spec/06-checklist.md` 实测适用场景。核对包版本、覆写白名单和文件摘要时查 `manifest.json`。
