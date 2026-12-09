// common/config: the configuration of the api, checked at start (ADR-002 "11. Правила за кода"), and the address of
// the web for the code that builds a link to it (`WEB_ORIGIN`, given by `ConfigModule.forRoot`).
export { type AppConfig, ConfigError, DATABASE_POOL_MIN, DEFAULT_VIES_URL, DEFAULT_WEB_ORIGIN, type FilesConfig, readConfig } from './config.js';
export { ConfigModule, WEB_ORIGIN } from './config.module.js';
