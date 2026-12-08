// The notifications as the screens call them: `toast(text)`, `toast.success(text)`, `toast.error(text)`. The library
// (sonner, behind ./sonner) is not in the first load of the app (ADR-001 §15): it is asked for when the app starts
// (<Toaster /> of app/app.tsx) and a call here waits for it, so a notification is shown as soon as the file is there.
type Sonner = (typeof import('./sonner'))['toast'];

function sonner(): Promise<Sonner> {
  return import('./sonner').then((m) => m.toast);
}

function show(...args: Parameters<Sonner>): void {
  void sonner().then((toast) => toast(...args));
}

export const toast = Object.assign(show, {
  success: (...args: Parameters<Sonner['success']>): void => {
    void sonner().then((toast) => toast.success(...args));
  },
  error: (...args: Parameters<Sonner['error']>): void => {
    void sonner().then((toast) => toast.error(...args));
  },
});
