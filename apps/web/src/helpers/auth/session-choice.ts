// "Към фирмите" on the first screen of a workspace without companies holds for the session, that is until "Изход":
// "/" opened again shows the list of the companies. The choice is kept where supabase-js keeps
// the session (localStorage), and a new login and "Изход" forget it, so the next login into a workspace without
// companies opens on the first screen again. A browser that refuses the storage only loses the choice. The key keeps
// its first name, so a choice already saved in a browser still holds.
const COMPANY_LIST_CHOSEN = 'invoicely.dashboard-chosen';

export function chooseCompanyList(): void {
  try {
    window.localStorage.setItem(COMPANY_LIST_CHOSEN, '1');
  } catch {
    // The storage is off: the choice holds only while "/" stays open (screens/home).
  }
}

export function companyListChosen(): boolean {
  try {
    return window.localStorage.getItem(COMPANY_LIST_CHOSEN) === '1';
  } catch {
    return false;
  }
}

export function forgetSessionChoices(): void {
  try {
    window.localStorage.removeItem(COMPANY_LIST_CHOSEN);
  } catch {
    // Nothing was kept.
  }
}
