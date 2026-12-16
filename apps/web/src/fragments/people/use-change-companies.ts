import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { companyKeys } from '../../services/companies';
import { changeMemberCompanies } from '../../services/generated';
import { peopleKeys, type Member, type MemberCompanies } from '../../services/people';
import { workspaceKeys } from '../../services/workspaces';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';

// The change of the companies of a member from the boxes: PUT .../members/{userId}/companies with the whole new scope.
// The boxes of a row wait for the answer, so the next click starts from the scope the api has. A refusal (409: the last
// member with all companies) is shown in full above the table. One who takes „Всички фирми“ away from himself no
// longer manages the workspace and goes to its home.
export function useChangeCompanies(workspaceId: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [changing, setChanging] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function change(member: Member, companies: MemberCompanies): Promise<void> {
    setChanging(member.userId);
    setRefusal(null);
    try {
      const changed = await changeMemberCompanies(workspaceId, member.userId, companies);
      if (changed.isSelf && !changed.allCompanies) {
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.me });
        await navigate({ to: '/w/$workspaceId', params: { workspaceId } });
        return;
      }
      // The lock of every „Всички фирми“ box may change with it, and the people of the companies (home, „Достъп до
      // фирмата“).
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: peopleKeys.members(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: companyKeys.listAll(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.me }),
      ]);
    } catch (e) {
      setRefusal(e instanceof ApiError ? e.message : t('peopleScreen.notChanged'));
    } finally {
      setChanging(null);
    }
  }

  return { changing, refusal, change };
}
