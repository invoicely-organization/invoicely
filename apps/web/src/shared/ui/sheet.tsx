import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { XIcon } from 'lucide-react';
import { DialogOverlay } from './dialog';
import { IconButton } from './icon-button';
import { cn } from './utils';
import { uiTexts } from './texts';

// The panel that slides in from the right (shadcn/ui Sheet, on the Dialog of Radix; INV-109: „Още“ and „Меню“ of the
// menu of a company, Yoan's "сгъващо се меню от дясно като drawer"). A white panel of the whole height at the right
// edge, never wider than the window less a strip of the page; the page behind is dimmed, and a click on it or Esc closes
// the panel. ADR-001 §16: the focus stays inside while it is open and goes back when it closes (Radix does both; a
// panel opened without SheetTrigger gives it back through `onCloseAutoFocus`). It slides in and out, unless the person
// asks for less motion. The dimmed page is the one of Dialog; the close button is IconButton on the white panel.
function Sheet(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger(props: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="sheet-close" {...props} />;
}

// The dimmed page behind the panel: the one of Dialog.
function SheetOverlay(props: React.ComponentProps<typeof DialogOverlay>) {
  return <DialogOverlay data-slot="sheet-overlay" {...props} />;
}

function SheetContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <SheetOverlay />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        data-side="right"
        className={cn(
          'fixed inset-y-0 right-0 z-50 flex w-sheet flex-col gap-4 overflow-y-auto rounded-l-3xl bg-background p-card shadow-lg outline-none data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out motion-reduce:animate-none',
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close asChild>
          <IconButton tone="secondary" icon={XIcon} label={uiTexts.close} className="absolute top-4 right-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-header" className={cn('flex flex-col gap-1 pr-10', className)} {...props} />;
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="sheet-title"
      className={cn('font-display text-2xl font-bold leading-tight tracking-tight', className)}
      {...props}
    />
  );
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="sheet-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger };
