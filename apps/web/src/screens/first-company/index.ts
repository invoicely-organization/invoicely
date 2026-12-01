import { lazyRouteComponent } from '@tanstack/react-router';

// screens/first-company: "/" of a workspace without companies (INV-211): which screen "/" shows (useHomeScreen) and the
// first screen "Добави първата си фирма". The screen is loaded only when it is shown (ADR-001 §15): it brings the form
// of "Добави фирма", which a workspace with companies never needs on "/".
export { useHomeScreen } from './use-home-screen';
export type { HomeScreen } from './use-home-screen';
export const FirstCompanyScreen = lazyRouteComponent(() => import('./first-company-screen'), 'FirstCompanyScreen');
