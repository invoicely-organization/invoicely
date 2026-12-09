import { Controller, Get, Param, Query, StreamableFile } from '@nestjs/common';
import { Public } from '../../common/auth/index.js';
import { fileNotFound } from './files.errors.js';
import { LOCAL_FILES_ROUTE, LocalFileStorage } from './local.storage.js';

// The files of the local driver (INV-125 К9). This controller is registered only when the api starts with
// FILES_DRIVER=local (FilesModule.forRoot): the tests and the local E2E stack; on staging and in production the route
// does not exist and answers 404. No login: as with Storage, the signed address itself is the access, for the 5
// minutes it is valid.
@Public()
@Controller(LOCAL_FILES_ROUTE)
export class LocalFilesController {
  constructor(private readonly storage: LocalFileStorage) {}

  @Get(':companyId/:sha256')
  async read(
    @Param('companyId') companyId: string,
    @Param('sha256') sha256: string,
    @Query('expires') expires: unknown,
    @Query('signature') signature: unknown,
  ): Promise<StreamableFile> {
    if (typeof expires !== 'string' || typeof signature !== 'string') throw fileNotFound();
    const file = await this.storage.read(`${companyId}/${sha256}`, expires, signature);
    if (file === null) throw fileNotFound();
    return new StreamableFile(file.bytes, { type: file.mime });
  }
}
