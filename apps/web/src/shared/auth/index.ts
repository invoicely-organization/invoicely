// shared/auth: the login through Supabase Auth (ADR-001 "2. Слоеве"). The only place that talks to Supabase. It also
// keeps what the user chose for the length of the session (INV-211 К5: "Към таблото").
export { accessToken, hasSession, safeReturnPath, sessionEmail, signIn, signOut, signUp } from './auth';
export { chooseDashboard, dashboardChosen } from './session-choice';
export type { SignInResult, SignUpResult } from './auth';
