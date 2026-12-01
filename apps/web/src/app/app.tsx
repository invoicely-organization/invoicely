import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import '@fontsource-variable/manrope';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/onest/400.css';
import '@fontsource/onest/500.css';
import '@fontsource/onest/600.css';
import '@fontsource/onest/700.css';
import { createQueryClient } from '../shared/api';
import '../shared/ui/theme.css';
import { Toaster } from '../shared/ui/sonner';
import { appTexts } from './texts';
import { router } from './router';

// The one cache of the app (ADR-001 §4), for the generated hooks of shared/api.
const queryClient = createQueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster containerAriaLabel={appTexts.notifications} />
    </QueryClientProvider>
  );
}
