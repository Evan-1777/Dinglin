export function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="加载中">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row">
          <span className="skeleton" style={{ width: 28, height: 28, borderRadius: 'var(--ui-radius-pill)' }} />
          <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="skeleton skeleton-bar" style={{ width: `${48 + (i % 3) * 14}%` }} />
            <span className="skeleton skeleton-bar" style={{ width: `${72 + (i % 2) * 12}%`, height: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="state-panel">
      <div className="state-panel-title">{title}</div>
      {action}
    </div>
  );
}

export function ErrorState({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="state-panel error" role="alert">
      <div className="state-panel-title">{title}</div>
      <button type="button" className="btn btn-outline" onClick={onRetry}>重试</button>
    </div>
  );
}
