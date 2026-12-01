import { useEffect, useState } from 'react';
import { UserIcon } from 'lucide-react';
import { LogoutMenuItem } from '../../features/logout';
import { sessionEmail } from '../../shared/auth';
import { Avatar, AvatarFallback } from '../../shared/ui/avatar';
import { Button } from '../../shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../shared/ui/dropdown-menu';
import { appLayoutTexts } from './texts';

interface UserMenuProps {
  // The name of the user (GET /me, the name of the registration); none while it loads.
  readonly name: string | undefined;
  readonly onLoggedOut: () => void;
}

// К2: the avatar on the right of the top bar; its menu shows the email of the session and "Изход". INV-211 К7: over the
// email, the name of the user, as in the prototype (its AccountMenu).
export function UserMenu({ name, onLoggedOut }: UserMenuProps) {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void sessionEmail().then((value) => {
      if (active) setEmail(value);
    });
    return () => {
      active = false;
    };
  }, []);

  const initial = email?.charAt(0).toUpperCase() ?? '';
  const fullName = name?.trim() ?? '';

  // modal={false}: an open modal menu hides the page with aria-hidden while its trigger stays focusable there, which axe
  // reports (ADR-001 §16); Esc and a click outside still close it and the focus goes back to the avatar.
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="focus-visible:ring-offset-canvas" aria-label={appLayoutTexts.accountMenu}>
          <Avatar>
            <AvatarFallback>{initial === '' ? <UserIcon aria-hidden="true" /> : initial}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {(email !== null || fullName !== '') && (
          <>
            <DropdownMenuLabel className="flex flex-col gap-0.5">
              {fullName !== '' && <span className="font-semibold">{fullName}</span>}
              {email !== null && <span className="truncate font-normal text-muted-foreground">{email}</span>}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        <LogoutMenuItem onLoggedOut={onLoggedOut} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
