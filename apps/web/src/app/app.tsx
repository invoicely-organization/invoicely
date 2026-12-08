import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { queryClient } from '../services/query-client';
import '../components/fonts';
import '../components/theme.css';
import { router } from './router';
import { t } from '../i18n/t';

// The notifications are not in the first file of the app (ADR-001 §15): their file is asked for at the start, next to
// the first screen, and nothing waits for it.
const Toaster = lazy(() => import('../components/sonner').then((m) => ({ default: m.Toaster })));

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Suspense fallback={null}>
        <Toaster containerAriaLabel={t('app.notifications')} />
      </Suspense>
    </QueryClientProvider>
  );
}
