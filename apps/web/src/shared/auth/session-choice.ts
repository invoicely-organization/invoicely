// INV-211 К5: "Към таблото" on the first screen of a workspace without companies holds for the session, that is until
// "Изход" (the Agent notes of the task): "/" opened again shows the dashboard. The choice is kept where supabase-js keeps
// the session (localStorage), and a new login and "Изход" forget it, so the next login into a workspace without
// companies opens on the first screen again. A browser that refuses the storage only loses the choice.
const DASHBOARD_CHOSEN = 'invoicely.dashboard-chosen';

export function chooseDashboard(): void {
  try {
    window.localStorage.setItem(DASHBOARD_CHOSEN, '1');
  } catch {
    // The storage is off: the choice holds only while "/" stays open (screens/home).
  }
}

export function dashboardChosen(): boolean {
  try {
    return window.localStorage.getItem(DASHBOARD_CHOSEN) === '1';
  } catch {
    return false;
  }
}

export function forgetSessionChoices(): void {
  try {
    window.localStorage.removeItem(DASHBOARD_CHOSEN);
  } catch {
    // Nothing was kept.
  }
}
