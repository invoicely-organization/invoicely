import { useState } from 'react';
import { CompanyDataStep } from './company-data-step';
import type { EikFound } from '../../services/companies';
import { EikStep } from './eik-step';

interface CompanyCreateFormProps {
  readonly workspaceId: string;
}

// "Добави фирма" in two steps, as in the prototype (INV-210): first only the ЕИК and "Намери", then what VIES gave and
// the other fields with "Запиши". "Друг ЕИК" starts over: each step is made anew, so nothing of one company stays for
// the next (К4). The fields, the checks and the POST are the ones of INV-82.
export function CompanyCreateForm({ workspaceId }: CompanyCreateFormProps) {
  const [found, setFound] = useState<EikFound | null>(null);
  if (found === null) return <EikStep onFound={setFound} />;
  return <CompanyDataStep key={found.eik} workspaceId={workspaceId} found={found} onOtherEik={() => setFound(null)} />;
}
