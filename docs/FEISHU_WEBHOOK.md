# 飞书 Webhook 旁路推送接入

本文档说明如何将 Dinglin 的非静默通知与响铃闹钟旁路转发至飞书群。旁路转发与 WebSocket、FCM 通道并行工作，不依赖设备在线状态，用于覆盖 HyperOS 等定制系统息屏后的推送盲区。

## 1. 转发原理与触发策略

<div style="margin:16px 0;padding:16px;border:1px solid #d2d2d7;border-radius:10px;background:#ffffff;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;line-height:1.5;">
  <div style="font-weight:600;margin-bottom:12px;">通知入站与飞书旁路并行流转</div>
  <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:stretch;">
    <div style="flex:1 1 160px;padding:10px 12px;border:1px solid #e5e5ea;border-radius:8px;background:#f5f5f7;">
      <div style="font-weight:600;font-size:12px;color:#6e6e73;">1. 通知入站</div>
      <div style="margin-top:6px;">Webhook / REST / MCP<br/>幂等去重与落库</div>
    </div>
    <div style="display:flex;align-items:center;color:#86868b;font-weight:600;">&#8594;</div>
    <div style="flex:1.2 1 190px;padding:10px 12px;border:1px solid #007aff;border-radius:8px;background:#f5f9ff;">
      <div style="font-weight:600;font-size:12px;color:#007aff;">2. 分发层</div>
      <div style="margin-top:6px;">WS 实时推送<br/>FCM / AlarmManager<br/><span style="color:#007aff;">飞书旁路（始终并行）</span></div>
    </div>
    <div style="display:flex;align-items:center;color:#86868b;font-weight:600;">&#8594;</div>
    <div style="flex:1 1 160px;padding:10px 12px;border:1px solid #e5e5ea;border-radius:8px;background:#f5f5f7;">
      <div style="font-weight:600;font-size:12px;color:#6e6e73;">3. 飞书群</div>
      <div style="margin-top:6px;">交互卡片<br/>优先级色条<br/>Web 回链按钮</div>
    </div>
  </div>
</div>

旁路发送在独立协程中执行：单次请求 10 秒超时、最多 16 个并发槽位，槽位占满时丢弃本次旁路并记录日志，不会阻塞通知入站接口。未配置 Webhook 地址时完全不启用，对既有部署零影响。

### 事件转发矩阵

| 事件 | 转发条件 | 卡片样式 | Web 回链 |
|---|---|---|---|
| `notification.created` | 优先级为 `normal` 或 `critical` | `critical` 红色顶栏，其余蓝色 | `/?notification=<通知 ID>` |
| `notification.created` | 优先级为 `silent` | 不转发 | — |
| `schedule.upsert` | `schedule_kind=alarm` 且 `schedule_state=ringing` | 红色顶栏 | `/?tab=schedules` |
| 其他调度状态与事件 | `notification.deleted`、批量已读、回执、设备测试等 | 不转发 | — |

Web 回链仅在 `DINGLIN_PUBLIC_URL` 配置为合法的 `http` / `https` 地址时生成；未配置时卡片只保留标题与正文，不影响投递。

## 2. 步骤一：建群并添加自定义机器人

1. 在飞书创建仅用于个人通知的最小群（可只包含自己）。
2. 进入群设置 → 群机器人 → 添加机器人 → 自定义机器人。
3. 填写机器人名称并复制生成的 Webhook 地址（形如 `https://open.feishu.cn/open-apis/bot/v2/hook/<token>`）。
4. 在安全设置中选择「签名校验」，复制密钥。签名校验不限制消息内容，适合 Dinglin 的任意标题与正文；自定义关键词模式需要每条消息都包含固定词，容易误拦截。

## 3. 步骤二：配置 Dinglin 服务端

| 配置项 | 环境变量 | CLI 参数 | 说明 |
|---|---|---|---|
| Webhook 地址 | `DINGLIN_FEISHU_WEBHOOK_URL` | `--feishu-webhook-url` | 留空即关闭旁路；非 `http` / `https` 地址会导致启动失败 |
| 签名密钥 | `DINGLIN_FEISHU_SECRET` | `--feishu-secret` | 可选；与飞书安全设置中的密钥一致 |
| 公网基址 | `DINGLIN_PUBLIC_URL` | `--public-url` | 可选；用于生成卡片中的 Web 回链 |

Docker Compose 部署时在 `.env` 中追加：

```dotenv
DINGLIN_FEISHU_WEBHOOK_URL=https://open.feishu.cn/open-apis/bot/v2/hook/<token>
DINGLIN_FEISHU_SECRET=<signing-secret>
DINGLIN_PUBLIC_URL=https://dinglin.example.com
```

二进制部署时直接传入参数：

```bash
DINGLIN_MASTER_KEY=<master-key> ./dinglin serve \
  --feishu-webhook-url "https://open.feishu.cn/open-apis/bot/v2/hook/<token>" \
  --feishu-secret "<signing-secret>" \
  --public-url "https://dinglin.example.com"
```

启动日志只输出「已启用」与是否开启签名校验，不打印 Webhook 地址或密钥。

## 4. 步骤三：验证连通性

### 来源与设备页一键测试

以 Master Key 或已绑定设备 Token 登录 Dinglin React Web 工作台，进入「来源与设备」。飞书已启用时会出现「飞书 Webhook 旁路已启用」状态与「测试飞书推送」按钮；点击后飞书群应立即收到标题为「Dinglin 飞书推送测试」的卡片。未启用时不渲染任何飞书元素。

### 接口测试

```bash
curl -X POST https://dinglin.example.com/api/v1/channels/feishu/test \
  -H "Authorization: Bearer <master-key>"
```

成功返回 `{"ok":true,"channel":"feishu"}`。未配置飞书返回 `400 feishu_not_configured`，飞书上游失败返回 `502 feishu_push_failed`，未鉴权返回 `401`。

### 真实通知验证

通过任意来源发送一条 `normal` 优先级通知：

```bash
curl -X POST https://dinglin.example.com/api/v1/webhook/<slug> \
  -H "Authorization: Bearer <source-token>" \
  -H "Content-Type: application/json" \
  -d '{"title":"部署完成","body":"main 分支已上线","priority":"normal"}'
```

飞书群应收到包含标题、正文与「在 Dinglin Web 中查看」按钮的卡片。点击按钮会打开通知详情并自动标记已读；未登录时先完成登录，再自动跳转到目标通知。再发送一条 `silent` 通知，飞书群不应收到任何卡片。

## 5. 排障速查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 飞书返回 `19021` | 签名校验失败 | 核对 `DINGLIN_FEISHU_SECRET` 与机器人密钥是否一致，并检查服务器时间偏差 |
| 飞书返回 `19024` | 关键词不匹配 | 当前使用自定义关键词模式，改为签名校验或调整关键词 |
| 飞书返回 `11232` | 触发频率限制 | 降低通知频率，等待限流窗口结束 |
| 卡片没有回链按钮 | 未配置或配置了非法 `DINGLIN_PUBLIC_URL` | 配置带 `http` / `https` 协议头的公网地址后重启 |
| 来源与设备页没有飞书入口 | 服务端未启用飞书 | 检查环境变量并确认启动日志中的启用状态 |
| 启动直接报错 | Webhook 地址非法 | 地址必须是绝对 `http` / `https` URL |

## 6. 行为边界

- 旁路只转发新通知与响铃闹钟，不同步已读、删除、回执等状态事件，避免在飞书群产生管理噪声。
- 正文超过 2000 字符时截断并追加省略号；正文为空时省略正文块，仅保留标题与可选回链。
- 飞书返回 HTTP 200 但业务码非零、或返回非 JSON 响应（例如代理错误页）时，均按失败处理并记录脱敏日志。
- 服务停机时最多等待 4 秒排空在途旁路请求，未完成的请求随进程退出放弃。
