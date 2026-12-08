import { type DynamicModule, Logger, Module } from '@nestjs/common';
import { Clock } from '../../common/clock/index.js';
import type { FilesConfig } from '../../common/config/index.js';
import { WorkspacesModule } from '../workspaces/index.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';
import { FILE_STORAGE } from './files.storage.js';
import { LocalFilesController } from './local-files.controller.js';
import { LocalFileStorage } from './local.storage.js';
import { fileStorageOf } from './storage-of.js';

// Module files (INV-125). Built from the settings of the files (common/config), read once at start: they pick the
// storage, and the route of the local files exists only with the local driver, as the test clock exists only in the
// test stack (INV-94 К11). Global, so a module that keeps a file (the PDF of an invoice, INV-168) gets FilesService
// without building the module again.
@Module({})
export class FilesModule {
  static forRoot(config: FilesConfig): DynamicModule {
    const local = config.driver === 'local';
    return {
      module: FilesModule,
      global: true,
      imports: [WorkspacesModule],
      controllers: local ? [FilesController, LocalFilesController] : [FilesController],
      providers: [
        { provide: FILE_STORAGE, useFactory: (clock: Clock) => fileStorageOf(config, clock, new Logger('Files')), inject: [Clock] },
        // The storage of the local driver, for the controller of its files.
        ...(local ? [{ provide: LocalFileStorage, useExisting: FILE_STORAGE }] : []),
        FilesService,
      ],
      exports: [FilesService],
    };
  }
}
