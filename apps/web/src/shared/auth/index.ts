// shared/auth: the login through Supabase Auth (ADR-001 "2. Слоеве"). The only place that talks to Supabase.
export { accessToken, hasSession, safeReturnPath, sessionEmail, signIn, signOut, signUp } from './auth';
export type { SignInResult, SignUpResult } from './auth';
