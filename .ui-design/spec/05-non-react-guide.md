# 05 非 React 平台参考指南

本规范面向 Flutter、React Native（Expo）与原生桌面端（Qt / SwiftUI / AppKit / WinUI 等）项目。非 React 项目不强制绑定 Radix Themes 或 `lucide-react`，而是复用同一套语义 Token、布局秩序与交互准则。

## 1. 消费机器可读 Token

从导出包的 `tokens/tokens.json` 读取结构化 JSON（包含 `base` 与所选主题的 `modes.light` / `modes.dark`）：

- **色彩空间**：主题色值以 OKLCH 字符串存储。目标框架不原生支持 OKLCH 时，在构建或主题映射层一次性转换为 sRGB / Hex / `Color.fromARGB`，严禁在业务组件内零散手写色值。
- **表面层级**：保留 `surface.canvas` / `surface.panel` / `surface.elevated` / `surface.subtle` 四级 3.4%–4.2% 的明度阶差，用于低边框分层；深色模式 `shadow.float` 为 `none`，改由明度抬升体现层次。
- **基础标尺**：直接映射 `space`（4px 步进）、`radius`（`8/12/9999px` 统一柔和圆角）、`breakpoint`（MD3 5 档断点）、`touch.minTarget`（`44`）、`motion.duration`（`150/200ms`）与 `font.sans` / `font.mono`。
- **覆写边界**：跨项目同样仅允许替换字体（`Google Sans Flex` + `HarmonyOS Sans SC` 回退或品牌字体）与可选强调色（`accent.*`），保持表面梯队与圆角一致。

## 2. 平台映射建议

| 规范概念 | Flutter | React Native (Expo) | 原生桌面端 |
|---|---|---|---|
| 主题切换 | `ThemeData` Light/Dark + `ThemeExtension` | `ThemeContext` / StyleSheet Token 表 | 系统外观监听 + 语义色资源 |
| 独立工作区 | `Scaffold` 内缩 + 圆角 `Material` | `View` 外距与 `borderRadius` | 原生分栏与圆角内容面板 |
| 浮层通透 | 仅模态/命令层使用 `BackdropFilter` + 实底退化 | 按需 `BlurView`，低端机退化至 `fallbackSurface` | 系统原生材质，遵循减少透明度设置 |
| 整体胶囊滑块 | `CustomPainter` 绘制轨道与填充 | 手势驱动圆角槽与内填充条 | 自绘槽内填充 |
| 滑动胶囊切换器 | `AnimatedAlign` / 分段滑块胶囊 | `Animated.View` 位移滑块 + `Pressable` | 原生分段胶囊控件 |
| 图标体系 | `lucide_icons` 或同风格线性图标 | `lucide-react-native` | 线性 SVG / SF Symbols |

## 3. 平台接入

1. 将 `spec/01-foundations.md` 的控件标尺映射到平台逻辑单位。按 `spec/02-layout.md` 区分窗口档位与父容器约束，使用 `LayoutBuilder` / `onLayout` 等响应局部宽度变化。
2. 通过平台安全区与命中测试 API 落实热区要求，检查实际可点范围。图标按 `spec/00-principles.md` §4 取舍，用 `semanticLabel` / `accessibilityLabel` 等提供无障碍名称。
3. 以平台原生语义表达 `spec/03-states-and-copy.md` 中的状态、焦点和错误关联。
4. **字体分发**：英文 `Google Sans Flex` 与中文 `HarmonyOS Sans SC` 按需子集加载，不无条件塞入超大未裁切字库导致包体膨胀。
