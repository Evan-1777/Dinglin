import { useEffect } from 'react';

interface InboxKeyboardOptions {
  enabled: boolean;
  onNext: () => void;
  onPrev: () => void;
  onToggleRead: () => void;
  onDelete: () => void;
  onSearch: () => void;
  onEscape: () => void;
}

export function useInboxKeyboard(opts: InboxKeyboardOptions) {
  useEffect(() => {
    if (!opts.enabled) return;
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      switch (e.key.toLowerCase()) {
        case 'j': e.preventDefault(); opts.onNext(); break;
        case 'k': e.preventDefault(); opts.onPrev(); break;
        case 'e': e.preventDefault(); opts.onToggleRead(); break;
        case 'delete':
        case 'backspace': e.preventDefault(); opts.onDelete(); break;
        case '/': e.preventDefault(); opts.onSearch(); break;
        case 'escape': opts.onEscape(); break;
        default: break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [opts]);
}
