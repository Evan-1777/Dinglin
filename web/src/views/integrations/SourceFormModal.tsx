import { useEffect, useRef, useState } from 'react';
import { Dialog, Switch } from 'radix-ui';
import { X } from 'lucide-react';
import type { DinglinSource, SourceKind } from '@/domain/models';
import { callbackUrlSchema, colorSchema, sourceSchema, sourceUpdateSchema } from '@/domain/validation';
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
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const colorRef = useRef<HTMLInputElement>(null);
  const callbackRef = useRef<HTMLInputElement>(null);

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
    const trimmedCallback = callbackUrl.trim();
    const parsed = editing
      ? sourceUpdateSchema.safeParse({ name, color, callback_url: trimmedCallback, enabled })
      : sourceSchema.safeParse({ name, slug: slug.trim().toLowerCase(), kind, color, callback_url: trimmedCallback });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((i) => { next[String(i.path[0])] = i.message; });
      setErrors(next);
      window.setTimeout(() => {
        if (next.name) nameRef.current?.focus();
        else if (next.slug) slugRef.current?.focus();
        else if (next.color) colorRef.current?.focus();
        else if (next.callback_url) callbackRef.current?.focus();
      }, 0);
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
                <input ref={nameRef} id="src-name" className="input" aria-label="来源名称" value={name}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'src-name-err' : undefined}
                  onChange={(e) => { setName(e.target.value); if (errors.name && e.target.value.trim()) setErrors((p) => ({ ...p, name: '' })); }}
                  onBlur={() => { if (name.trim()) setErrors((p) => ({ ...p, name: '' })); }} />
                {errors.name && <span id="src-name-err" className="field-error">{errors.name}</span>}
              </div>
              {!editing && (
                <div className="field">
                  <label className="field-label" htmlFor="src-slug">Slug</label>
                  <input ref={slugRef} id="src-slug" className="input mono" aria-label="来源 Slug" value={slug}
                    aria-invalid={Boolean(errors.slug)}
                    aria-describedby={errors.slug ? 'src-slug-err' : undefined}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSlug(val);
                      if (errors.slug && sourceSchema.shape.slug.safeParse(val.trim().toLowerCase()).success) setErrors((p) => ({ ...p, slug: '' }));
                    }}
                    onBlur={() => {
                      const normalized = slug.trim().toLowerCase();
                      setSlug(normalized);
                      if (sourceSchema.shape.slug.safeParse(normalized).success) setErrors((p) => ({ ...p, slug: '' }));
                    }} />
                  {errors.slug ? <span id="src-slug-err" className="field-error">{errors.slug}</span>
                    : <span className="field-hint mono">/api/v1/webhook/{slug || 'slug'}</span>}
                </div>
              )}
              <div className="field">
                <span className="field-label">色标</span>
                <div className="row gap-2" style={{ flexWrap: 'wrap' }}>
                  {COLOR_PRESETS.map((c) => (
                    <button key={c} type="button" className="color-swatch" aria-label={`选择颜色 ${c}`} aria-pressed={color.toLowerCase() === c.toLowerCase()}
                      style={{ background: c }} onClick={() => { setColor(c); if (errors.color) setErrors((p) => ({ ...p, color: '' })); }} />
                  ))}
                  <input ref={colorRef} className="input mono" aria-label="自定义颜色 Hex" value={color}
                    aria-invalid={Boolean(errors.color)}
                    aria-describedby={errors.color ? 'src-color-err' : undefined}
                    onChange={(e) => {
                      setColor(e.target.value);
                      if (errors.color && colorSchema.safeParse(e.target.value).success) setErrors((p) => ({ ...p, color: '' }));
                    }} style={{ width: 110 }} />
                </div>
                {errors.color && <span id="src-color-err" className="field-error">{errors.color}</span>}
              </div>
              <div className="field">
                <label className="field-label" htmlFor="src-cb">默认回执回调地址</label>
                <input ref={callbackRef} id="src-cb" className="input mono" aria-label="默认回执回调地址" placeholder="https://" value={callbackUrl}
                  aria-invalid={Boolean(errors.callback_url)}
                  aria-describedby={errors.callback_url ? 'src-cb-err' : undefined}
                  onChange={(e) => {
                    setCallbackUrl(e.target.value);
                    if (errors.callback_url && callbackUrlSchema.safeParse(e.target.value.trim()).success) setErrors((p) => ({ ...p, callback_url: '' }));
                  }}
                  onBlur={() => {
                    if (callbackUrlSchema.safeParse(callbackUrl.trim()).success) setErrors((p) => ({ ...p, callback_url: '' }));
                  }} />
                {errors.callback_url && <span id="src-cb-err" className="field-error">{errors.callback_url}</span>}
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
