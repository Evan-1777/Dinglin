import { useState } from 'react';
import { Dialog, Switch } from 'radix-ui';
import { Check, Copy, FileCode2, KeyRound, Monitor, Pencil, Plus, Send, Smartphone, Trash2, X } from 'lucide-react';
import type { DinglinDevice, DinglinSource } from '@/domain/models';
import { formatRelative } from '@/domain/time';
import { appStore, useAppStore } from '@/state/appStore';
import { copyText } from '@/services/webPlatform';
import { useToast } from '@/components/ui/ToastViewport';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { MobileFab } from '@/components/ui/MobileFab';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState, SkeletonList } from '@/components/ui/StateViews';
import { SourceFormModal } from '@/views/integrations/SourceFormModal';
import { PairingCodeModal } from '@/views/integrations/PairingCodeModal';
import { OneTimeSecretModal } from '@/views/integrations/OneTimeSecretModal';

function buildSnippet(src: DinglinSource, baseUrl: string): string {
  const url = baseUrl.replace(/\/+$/, '');
  if (src.kind === 'agent') {
    return JSON.stringify({
      mcpServers: {
        dinglin: { command: 'dinglin', args: ['mcp-stdio', '--server', `${url}/mcp`, '--token', '<AGENT_TOKEN>'] },
      },
    }, null, 2);
  }
  return `curl -X POST '${url}/api/v1/webhook/${src.slug}' \\
  -H 'Authorization: Bearer <WEBHOOK_TOKEN>' \\
  -H 'Content-Type: application/json' \\
  -d '{"title":"构建完成","body":"任务已结束","priority":"normal"}'`;
}

type ConfirmState = { kind: 'source' | 'device'; id: string; name: string } | null;

export function IntegrationsView() {
  const state = useAppStore();
  const { showToast } = useToast();
  const [sourceForm, setSourceForm] = useState<{ open: boolean; editing: DinglinSource | null }>({ open: false, editing: null });
  const [pairingOpen, setPairingOpen] = useState(false);
  const [snippet, setSnippet] = useState<DinglinSource | null>(null);
  const [snippetCopied, setSnippetCopied] = useState(false);
  const [rotated, setRotated] = useState<{ token: string } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [renameDevice, setRenameDevice] = useState<DinglinDevice | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [feishuBusy, setFeishuBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) showToast(ok, 'success'); }
    catch (err) { showToast(err instanceof Error ? err.message : '操作失败', 'danger'); }
  };

  const feishuTest = async () => {
    setFeishuBusy(true);
    try { await appStore.testFeishu(); showToast('飞书测试推送已发送', 'success'); }
    catch (err) { showToast(err instanceof Error ? err.message : '测试推送失败', 'danger'); }
    finally { setFeishuBusy(false); }
  };

  const rotate = async (src: DinglinSource) => {
    try { const res = await appStore.rotateSourceToken(src.id); setRotated({ token: res.token }); }
    catch (err) { showToast(err instanceof Error ? err.message : '轮换失败', 'danger'); }
  };

  const copySnippet = async () => {
    if (!snippet) return;
    const ok = await copyText(buildSnippet(snippet, state.serverUrl));
    if (ok) { setSnippetCopied(true); window.setTimeout(() => setSnippetCopied(false), 1500); }
    else showToast('复制失败，请手动选择复制', 'danger');
  };

  return (
    <div className="integrations-view view-scroll">
      <div className="view-toolbar">
        <span className="view-toolbar-summary tabular-nums">
          {state.sources.length} 个来源 · {state.devices.length} 台设备
        </span>
        <div className="row gap-2">
          <button type="button" className="btn btn-soft" aria-label="生成配对码" onClick={() => setPairingOpen(true)}>
            <KeyRound size={15} strokeWidth={1.75} />生成配对码
          </button>
          <button type="button" className="btn btn-solid desktop-only" aria-label="新建来源" onClick={() => setSourceForm({ open: true, editing: null })}>
            <Plus size={15} strokeWidth={2} />新建来源
          </button>
        </div>
      </div>

      <div className="integrations-body">
        {state.channels.feishu_enabled && (
          <div className="channel-row">
            <span className="status-dot connected" aria-hidden="true" />
            <span>飞书 Webhook 旁路已启用</span>
            <div className="grow" />
            <button type="button" className="btn btn-soft btn-sm" aria-label="测试飞书推送" disabled={feishuBusy} onClick={() => void feishuTest()}>
              {feishuBusy && <span className="spinner" aria-hidden="true" />}测试飞书推送
            </button>
          </div>
        )}

        <section className="integ-section">
          <div className="section-head">
            <h2 className="section-title">通知来源</h2>
            <span className="section-count tabular-nums">{state.sources.length}</span>
          </div>
          {state.loading && state.sources.length === 0 ? <SkeletonList rows={3} />
            : state.sources.length === 0 ? <EmptyState title="暂无来源" action={<button type="button" className="btn btn-soft" onClick={() => setSourceForm({ open: true, editing: null })}>新建来源</button>} />
              : (
                <div className="integ-card">
                  <div className="source-table-head">
                    <span>名称</span><span>类型</span><span>Slug / Token</span><span>启用</span><span />
                  </div>
                  {state.sources.map((src) => (
                    <div key={src.id} className="source-row" data-testid="source-row">
                      <span className="row gap-2 truncate" style={{ fontWeight: 'var(--ui-font-weight-medium)' }}>
                        <span className="sidebar-source-dot" style={{ background: src.color }} aria-hidden="true" />
                        <span className="truncate">{src.name}</span>
                      </span>
                      <span>
                        <span className="detail-tag">{src.kind === 'webhook' ? 'Webhook' : 'Agent'}</span>
                      </span>
                      <span className="mono muted truncate" style={{ fontSize: 'var(--ui-font-size-xs)' }}>{src.slug} · {src.token_prefix}…</span>
                      <Switch.Root className="ui-switch" checked={src.enabled} aria-label={`启用来源 ${src.name}`}
                        onCheckedChange={(v) => void run(() => appStore.updateSource(src.id, { enabled: v }))}>
                        <Switch.Thumb className="ui-switch-thumb" />
                      </Switch.Root>
                      <div className="source-row-actions">
                        <IconActionButton ariaLabel={`复制 ${src.name} 接入片段`} onClick={() => setSnippet(src)}><FileCode2 size={15} strokeWidth={1.75} /></IconActionButton>
                        <IconActionButton ariaLabel={`编辑 ${src.name}`} onClick={() => setSourceForm({ open: true, editing: src })}><Pencil size={15} strokeWidth={1.75} /></IconActionButton>
                        <IconActionButton ariaLabel={`轮换 ${src.name} 令牌`} onClick={() => void rotate(src)}><KeyRound size={15} strokeWidth={1.75} /></IconActionButton>
                        <IconActionButton ariaLabel={`删除来源 ${src.name}`} className="danger" onClick={() => setConfirm({ kind: 'source', id: src.id, name: src.name })}><Trash2 size={15} strokeWidth={1.75} /></IconActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
        </section>

        <section className="integ-section">
          <div className="section-head">
            <h2 className="section-title">已绑定设备</h2>
            <span className="section-count tabular-nums">{state.devices.length}</span>
          </div>
          {state.devices.length === 0 ? <EmptyState title="暂无设备" action={<button type="button" className="btn btn-soft" onClick={() => setPairingOpen(true)}>生成配对码</button>} />
            : (
              <div className="integ-card">
                <div className="device-table-head">
                  <span>设备</span><span>推送通道</span><span>最近活跃</span><span />
                </div>
                {state.devices.map((dev) => (
                  <div key={dev.id} className="device-row" data-testid="device-row">
                    <span className="row gap-2 truncate" style={{ fontWeight: 'var(--ui-font-weight-medium)' }}>
                      {dev.platform === 'web' ? <Monitor size={15} strokeWidth={1.75} className="muted" /> : <Smartphone size={15} strokeWidth={1.75} className="muted" />}
                      <span className="truncate">{dev.name}</span>
                      <span
                        className={`status-dot ${dev.online ? 'connected' : ''}`}
                        style={dev.online ? undefined : { background: 'var(--ui-border-strong)' }}
                        aria-label={dev.online ? '在线' : '离线'}
                        title={dev.online ? '在线' : '离线'}
                      />
                    </span>
                    <span><span className="detail-tag">{dev.push_mode === 'ws' ? 'WS' : dev.push_mode === 'fcm' ? 'FCM' : 'Web'}</span></span>
                    <span className="mono muted tabular-nums" style={{ fontSize: 'var(--ui-font-size-xs)' }}>{dev.last_seen_at ? formatRelative(dev.last_seen_at) : '—'}</span>
                    <div className="device-row-actions">
                      <IconActionButton ariaLabel={`重命名 ${dev.name}`} onClick={() => { setRenameDevice(dev); setRenameValue(dev.name); setRenameError(''); }}><Pencil size={15} strokeWidth={1.75} /></IconActionButton>
                      <IconActionButton ariaLabel={`测试推送 ${dev.name}`} onClick={() => void run(() => appStore.testDevicePush(dev.id), '测试推送已发送')}><Send size={15} strokeWidth={1.75} /></IconActionButton>
                      <IconActionButton ariaLabel={`解绑 ${dev.name}`} className="danger" onClick={() => setConfirm({ kind: 'device', id: dev.id, name: dev.name })}><Trash2 size={15} strokeWidth={1.75} /></IconActionButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
        </section>
      </div>

      <MobileFab ariaLabel="新建来源" onClick={() => setSourceForm({ open: true, editing: null })} />

      <SourceFormModal open={sourceForm.open} onOpenChange={(v) => setSourceForm((prev) => ({ ...prev, open: v }))} editing={sourceForm.editing} />
      <PairingCodeModal open={pairingOpen} onOpenChange={setPairingOpen} />
      <OneTimeSecretModal open={rotated !== null} onOpenChange={(v) => { if (!v) setRotated(null); }} title="令牌已轮换" token={rotated?.token ?? ''} />

      <Dialog.Root open={snippet !== null} onOpenChange={(v) => { if (!v) { setSnippet(null); setSnippetCopied(false); } }}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-overlay" />
          <Dialog.Content className="modal-card" aria-describedby={undefined}>
            <div className="modal-head">
              <Dialog.Title className="modal-title" style={{ fontSize: 'var(--ui-font-size-lg)' }}>接入片段 · {snippet?.name}</Dialog.Title>
              <Dialog.Close asChild><button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button></Dialog.Close>
            </div>
            <pre className="snippet-box mono">{snippet ? buildSnippet(snippet, state.serverUrl) : ''}</pre>
            <div className="modal-actions">
              <Dialog.Close asChild><button type="button" className="btn btn-soft">关闭</button></Dialog.Close>
              <button type="button" className="btn btn-solid" onClick={() => void copySnippet()}>
                {snippetCopied ? <Check size={15} strokeWidth={1.75} /> : <Copy size={15} strokeWidth={1.75} />}
                {snippetCopied ? '已复制' : '复制'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={renameDevice !== null} onOpenChange={(v) => { if (!v) { setRenameDevice(null); setRenameError(''); } }}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-overlay" />
          <Dialog.Content className="modal-card" style={{ maxWidth: '400px' }} aria-describedby={undefined}>
            <div className="modal-head">
              <Dialog.Title className="modal-title" style={{ fontSize: 'var(--ui-font-size-lg)' }}>重命名设备</Dialog.Title>
              <Dialog.Close asChild><button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button></Dialog.Close>
            </div>
            <form className="modal-form" onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = renameValue.trim();
              if (!trimmed) { setRenameError('请输入设备名称'); return; }
              if (!renameDevice || renameBusy) return;
              setRenameBusy(true);
              try {
                await appStore.updateDevice(renameDevice.id, trimmed);
                showToast('设备已重命名', 'success');
                setRenameDevice(null);
                setRenameError('');
              } catch (err) {
                showToast(err instanceof Error ? err.message : '操作失败', 'danger');
              } finally {
                setRenameBusy(false);
              }
            }}>
              <div className="field">
                <input autoFocus className="input" aria-label="设备名称" aria-invalid={Boolean(renameError)}
                  aria-describedby={renameError ? 'rename-device-err' : undefined}
                  value={renameValue}
                  onChange={(e) => { setRenameValue(e.target.value); if (renameError && e.target.value.trim()) setRenameError(''); }} />
                {renameError && <span id="rename-device-err" className="field-error">{renameError}</span>}
              </div>
              <div className="modal-actions">
                <Dialog.Close asChild><button type="button" className="btn btn-soft" disabled={renameBusy}>取消</button></Dialog.Close>
                <button type="submit" className="btn btn-solid" disabled={renameBusy}>
                  {renameBusy && <span className="spinner" aria-hidden="true" />}保存
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(v) => { if (!v) setConfirm(null); }}
        title={confirm?.kind === 'device' ? `解绑设备 ${confirm.name}` : `删除来源 ${confirm?.name}`}
        description={confirm?.kind === 'device' ? '设备令牌将立即失效，需要重新配对。' : '来源令牌将失效，历史通知仍保留。'}
        confirmLabel={confirm?.kind === 'device' ? '解绑设备' : '删除来源'}
        onConfirm={() => {
          const c = confirm; setConfirm(null);
          if (!c) return;
          void run(c.kind === 'device' ? () => appStore.deleteDevice(c.id) : () => appStore.deleteSource(c.id),
            c.kind === 'device' ? '设备已解绑' : '来源已删除');
        }}
      />
    </div>
  );
}
