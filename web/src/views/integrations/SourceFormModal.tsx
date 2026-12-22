import { useEffect, useState } from 'react';
import { Dialog, Switch } from 'radix-ui';
import { X } from 'lucide-react';
import type { DinglinSource, SourceKind } from '@/domain/models';
import { sourceSchema, sourceUpdateSchema } from '@/domain/validation';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { useToast } from '@/components/ui/ToastViewport';
import { appStore } from '@/state/appStore';
import { OneTimeSecretModal } from '@/views/integrations/OneTimeSecretModal';

const COLOR_PRESETS = ['#14161A', '#007AFF', '#34C759', '#FF9500', '#FF3B30', '#AF52DE'];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: DinglinSource | null;
}

export function SourceFormModal({ open, onOpenChange, editing }: Props) {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [kind, setKind] = useState<SourceKind>('webhook');
  const [color, setColor] = useState('#14161A');
  const [callbackUrl, setCallbackUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ token: string; callbackSecret?: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setSlug(editing?.slug ?? '');
    setKind(editing?.kind ?? 'webhook');
    setColor(editing?.color ?? '#14161A');
    setCallbackUrl(editing?.callback_url ?? '');
    setEnabled(editing?.enabled ?? true);
    setErrors({});
  }, [open, editing]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = editing
      ? sourceUpdateSchema.safeParse({ name, color, callback_url: callbackUrl, enabled })
      : sourceSchema.safeParse({ name, slug: slug.trim().toLowerCase(), kind, color, callback_url: callbackUrl });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((i) => { next[String(i.path[0])] = i.message; });
      setErrors(next);
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await appStore.updateSource(editing.id, parsed.data as any);
        showToast('来源已保存', 'success');
        onOpenChange(false);
      } else {
        const res = await appStore.createSource(parsed.data as any);
        onOpenChange(false);
        setSecret({ token: res.token, callbackSecret: res.callback_secret });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败', 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-overlay" />
          <Dialog.Content className="modal-card" aria-describedby={undefined}>
            <div className="modal-head">
              <Dialog.Title className="modal-title" style={{ fontSize: 'var(--ui-font-size-lg)' }}>{editing ? '编辑来源' : '新建来源'}</Dialog.Title>
              <Dialog.Close asChild><button type="button" className="icon-action" aria-label="关闭"><X size={16} strokeWidth={1.75} /></button></Dialog.Close>
            </div>
            <form className="modal-form" onSubmit={submit} noValidate>
              {!editing && (
                <CapsuleTabs<SourceKind>
                  ariaLabel="来源类型"
                  value={kind}
                  onChange={setKind}
                  options={[{ value: 'webhook', label: 'Webhook' }, { value: 'agent', label: 'Agent' }]}
                />
              )}
              <div className="field">
                <label className="field-label" htmlFor="src-name">名称</label>
                <input id="src-name" className="input" aria-label="来源名称" value={name}
                  aria-invalid={Boolean(errors.name)}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => { if (name.trim()) setErrors((p) => ({ ...p, name: '' })); }} />
                {errors.name && <span className="field-error">{errors.name}</span>}
              </div>
              {!editing && (
                <div className="field">
                  <label className="field-label" htmlFor="src-slug">Slug</label>
                  <input id="src-slug" className="input mono" aria-label="来源 Slug" value={slug}
                    aria-invalid={Boolean(errors.slug)}
                    onChange={(e) => setSlug(e.target.value)}
                    onBlur={() => { if (sourceSchema.shape.slug.safeParse(slug).success) setErrors((p) => ({ ...p, slug: '' })); }} />
                  {errors.slug ? <span className="field-error">{errors.slug}</span>
                    : <span className="field-hint mono">/api/v1/webhook/{slug || 'slug'}</span>}
                </div>
              )}
              <div className="field">
                <span className="field-label">色标</span>
                <div className="row gap-2" style={{ flexWrap: 'wrap' }}>
                  {COLOR_PRESETS.map((c) => (
                    <button key={c} type="button" className="color-swatch" aria-label={`选择颜色 ${c}`} aria-pressed={color.toLowerCase() === c.toLowerCase()}
                      style={{ background: c }} onClick={() => setColor(c)} />
                  ))}
                  <input className="input mono" aria-label="自定义颜色 Hex" value={color}
                    aria-invalid={Boolean(errors.color)}
                    onChange={(e) => setColor(e.target.value)} style={{ width: 110 }} />
                </div>
                {errors.color && <span className="field-error">{errors.color}</span>}
              </div>
              <div className="field">
                <label className="field-label" htmlFor="src-cb">默认回执回调地址</label>
                <input id="src-cb" className="input mono" aria-label="默认回执回调地址" placeholder="https://" value={callbackUrl}
                  aria-invalid={Boolean(errors.callback_url)}
                  onChange={(e) => setCallbackUrl(e.target.value)}
                  onBlur={() => { if (!callbackUrl || /^https?:\/\//i.test(callbackUrl)) setErrors((p) => ({ ...p, callback_url: '' })); }} />
                {errors.callback_url && <span className="field-error">{errors.callback_url}</span>}
              </div>
              {editing && (
                <label className="toggle-line">
                  <span>启用来源</span>
                  <Switch.Root className="ui-switch" checked={enabled} onCheckedChange={setEnabled} aria-label="启用来源">
                    <Switch.Thumb className="ui-switch-thumb" />
                  </Switch.Root>
                </label>
              )}
              <div className="modal-actions">
                <Dialog.Close asChild><button type="button" className="btn btn-soft">取消</button></Dialog.Close>
                <button type="submit" className="btn btn-solid" disabled={busy}>
                  {busy && <span className="spinner" aria-hidden="true" />}
                  {editing ? '保存' : '创建来源'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <OneTimeSecretModal
        open={secret !== null}
        onOpenChange={(v) => { if (!v) setSecret(null); }}
        title="来源创建成功"
        token={secret?.token ?? ''}
        callbackSecret={secret?.callbackSecret}
      />
    </>
  );
}
