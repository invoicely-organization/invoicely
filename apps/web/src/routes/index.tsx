import { createRoute } from '@tanstack/react-router';
import { DashboardScreen } from '../screens/dashboard';
import { appRoute } from './app';

// "/": the company list (ADR-001 "3.").
export const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: DashboardScreen,
});
