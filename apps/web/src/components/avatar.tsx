import * as React from 'react';
import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { cn } from './utils';

function Avatar({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn('relative flex size-10 shrink-0 overflow-hidden rounded-full', className)}
      {...props}
    />
  );
}

function AvatarImage({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return <AvatarPrimitive.Image data-slot="avatar-image" className={cn('aspect-square size-full', className)} {...props} />;
}

function AvatarFallback({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn('flex size-full items-center justify-center rounded-full bg-primary-soft font-display text-base font-bold text-primary-text', className)}
      {...props}
    />
  );
}

// The first letter of a name in a circle (a person) or, with another className, in a square (a workspace). It only
// decorates: the name is written next to it, so it is hidden from a screen reader.
function AvatarInitial({ name, className, fallbackClassName }: { readonly name: string; readonly className?: string; readonly fallbackClassName?: string }) {
  return (
    <Avatar aria-hidden="true" className={className}>
      <AvatarFallback className={fallbackClassName}>{name.trim().charAt(0)}</AvatarFallback>
    </Avatar>
  );
}

export { Avatar, AvatarImage, AvatarFallback, AvatarInitial };
