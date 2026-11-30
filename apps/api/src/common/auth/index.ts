// common/auth: the Supabase JWT check and the current user (ADR-002 "3. Модули", "13. Сигурност").
export { AuthModule } from './auth.module.js';
export { CurrentUser } from './current-user.decorator.js';
export { Public } from './public.decorator.js';
export type { AuthUser } from './auth-user.js';
