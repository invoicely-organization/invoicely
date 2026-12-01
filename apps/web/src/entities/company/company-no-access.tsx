import { Link } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { ApiError } from '../../shared/api';
import { Alert, AlertDescription } from '../../shared/ui/alert';
import { companyTexts } from './texts';

// The answer of the api when the user has no access to the company (ADR-002 §8: 403).
export function isNoAccess(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

// The answer 403 on a screen of a company (ADR-001 §11): "Нямаш достъп до тази фирма" with the link to the dashboard,
// and nothing of the company. One place for every screen of a company („Данни на фирмата“, „Номерация“, „Периоди“,
// „Сметкоплан“).
export function CompanyNoAccess() {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription>
        <p>{companyTexts.noAccess}</p>
        <Link to="/" className="font-medium underline underline-offset-4 hover:no-underline">
          {companyTexts.toDashboard}
        </Link>
      </AlertDescription>
    </Alert>
  );
}
