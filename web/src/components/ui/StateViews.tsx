import { AlertCircle, Inbox } from 'lucide-react';

export function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="加载中">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row">
          <span className="skeleton" style={{ width: 32, height: 32, borderRadius: 10, flexShrink: 0 }} />
          <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="skeleton skeleton-bar" style={{ width: `${44 + (i % 3) * 16}%` }} />
            <span className="skeleton skeleton-bar" style={{ width: `${68 + (i % 2) * 14}%`, height: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  icon,
  action,
}: {
  title: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="state-panel">
      <div className="state-panel-icon" aria-hidden="true">
        {icon ?? <Inbox size={20} strokeWidth={1.65} />}
      </div>
      <div className="state-panel-title">{title}</div>
      {action}
    </div>
  );
}

export function ErrorState({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="state-panel error" role="alert">
      <div className="state-panel-icon" aria-hidden="true">
        <AlertCircle size={20} strokeWidth={1.65} />
      </div>
      <div className="state-panel-title">{title}</div>
      <button type="button" className="btn btn-outline" onClick={onRetry}>重试</button>
    </div>
  );
}
