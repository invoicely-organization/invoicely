import type { Clock } from '../../common/clock/index.js';
import type { FilesConfig } from '../../common/config/index.js';
import { type FileStorage, type FilesLog, NoFileStorage } from './files.storage.js';
import { LocalFileStorage } from './local.storage.js';
import { SupabaseFileStorage, supabaseStorageApi } from './supabase.storage.js';

// The storage of the settings of the api (FILES_DRIVER of common/config). With the driver supabase and no key (or no
// address of the project) the log says so once, at start, and the storage answers 503 to every action (INV-125 К7).
export function fileStorageOf(config: FilesConfig, clock: Clock, log: FilesLog): FileStorage {
  if (config.driver === 'local') return new LocalFileStorage(config.localDir, clock);
  if (config.secretKey === null || config.supabaseUrl === null) {
    log.warn(`Storage не е настроен: липсва ${config.secretKey === null ? 'SUPABASE_SECRET_KEY' : 'SUPABASE_URL'}`);
    return new NoFileStorage();
  }
  return new SupabaseFileStorage(supabaseStorageApi(config.supabaseUrl, config.secretKey), log);
}
