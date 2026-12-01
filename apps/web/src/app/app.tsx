import { RouterProvider } from '@tanstack/react-router';
import '@fontsource-variable/manrope';
import '../shared/ui/theme.css';
import { Toaster } from '../shared/ui/sonner';
import { appTexts } from './texts';
import { router } from './router';

export function App() {
  return (
    <>
      <RouterProvider router={router} />
      <Toaster containerAriaLabel={appTexts.notifications} />
    </>
  );
}
