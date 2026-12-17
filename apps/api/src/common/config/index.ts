// common/config: the configuration of the api, checked at start, and the address of
// the web for the code that builds a link to it (`WEB_ORIGIN`, given by `ConfigModule.forRoot`).
export { type AppConfig, ConfigError, DATABASE_POOL_MIN, DEFAULT_SCAN_MODEL, DEFAULT_VIES_URL, DEFAULT_WEB_ORIGIN, type FilesConfig, type ScanConfig, readConfig } from './config.js';
export { ConfigModule, SCAN_CONFIG, WEB_ORIGIN } from './config.module.js';
