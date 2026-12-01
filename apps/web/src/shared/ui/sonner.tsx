import { Toaster as Sonner, toast, type ToasterProps } from 'sonner';

// The notifications (toast): shadcn's sonner, coloured by the theme tokens. The app mounts <Toaster /> once.
// The look of the prototype: a dark pill at the bottom, in the middle; the button inside it is a pill too.
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-center"
      className="toaster group"
      toastOptions={{
        // unstyled: sonner's own look (a white box with a border) would win over the classes below.
        unstyled: true,
        classNames: {
          toast: 'flex w-full items-center gap-3 rounded-full bg-inverse py-2 pr-2 pl-4.5 font-sans text-base font-medium text-inverse-foreground shadow-lg',
          content: 'flex min-w-0 flex-col py-1',
          description: 'text-sm text-inverse-foreground',
          actionButton: 'ml-auto h-8 shrink-0 rounded-full bg-primary px-3.5 text-sm font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-inverse-foreground',
          cancelButton: 'h-8 shrink-0 rounded-full bg-muted px-3.5 text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inverse-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster, toast };
