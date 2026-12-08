import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Building2Icon, UserIcon } from 'lucide-react';
import { LogoutMenuItem } from '../../fragments/auth/logout-menu-item';
import { sessionEmail } from '../../helpers/auth/auth';
import { Avatar, AvatarFallback } from '../../components/avatar';
import { Button } from '../../components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu';
import { t } from '../../i18n/t';

interface UserMenuProps {
  // The name of the user (GET /me, the name of the registration); none while it loads.
  readonly name: string | undefined;
  // The workspace the user works in (GET /me); none while it loads, or for a user without one yet.
  readonly workspaceName: string | undefined;
  readonly onLoggedOut: () => void;
}

// К2: the avatar on the right of the top bar; its menu shows the email of the session and "Изход". INV-211 К7: over the
// email, the name of the user, as in the prototype (its AccountMenu). INV-109 К21: under them the row „Кантора: {име}“,
// the way to the screen „Кантора“ (INV-80 К4), which is no longer a pill of the top bar.
export function UserMenu({ name, workspaceName, onLoggedOut }: UserMenuProps) {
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
        <Button variant="ghost" size="icon" className="focus-visible:ring-offset-canvas" aria-label={t('appLayout.accountMenu')}>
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
        {workspaceName !== undefined && (
          <DropdownMenuItem asChild>
            <Link to="/workspace">
              <Building2Icon aria-hidden="true" />
              <span className="truncate">{t('appLayout.workspace', { name: workspaceName })}</span>
            </Link>
          </DropdownMenuItem>
        )}
        <LogoutMenuItem onLoggedOut={onLoggedOut} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
