import { Plus } from 'lucide-react';

export function MobileFab({ ariaLabel, onClick }: { ariaLabel: string; onClick: () => void }) {
  return (
    <button type="button" className="mobile-fab" aria-label={ariaLabel} onClick={onClick}>
      <Plus size={22} strokeWidth={2} />
    </button>
  );
}
