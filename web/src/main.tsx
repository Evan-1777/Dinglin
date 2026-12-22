import '@radix-ui/themes/styles.css';
import '@ui-design/tokens.css';
import './styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ToastViewport } from '@/components/ui/ToastViewport';
import { App } from '@/App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ToastViewport>
        <App />
      </ToastViewport>
    </ThemeProvider>
  </StrictMode>,
);
