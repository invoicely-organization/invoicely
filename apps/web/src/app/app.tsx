import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { createQueryClient } from '../shared/api';
import '../shared/ui/fonts';
import '../shared/ui/theme.css';
import { Toaster } from '../shared/ui/sonner';
import { router } from './router';
import { t } from '../i18n/t';

// The one cache of the app (ADR-001 §4), for the generated hooks of shared/api.
const queryClient = createQueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster containerAriaLabel={t('app.notifications')} />
    </QueryClientProvider>
  );
}
