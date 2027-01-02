import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/shared/AppErrorBoundary';
import { initFrontendSentry } from './lib/sentry';
import './index.css';

initFrontendSentry(import.meta.env.VITE_SENTRY_DSN);

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
