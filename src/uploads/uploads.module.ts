import { Global, Module } from '@nestjs/common';
import { ImageService } from './image.service';
import { S3StorageProvider } from './s3-storage.provider';
import { STORAGE_PROVIDER } from './storage.provider';

@Global()
@Module({
  providers: [ImageService, S3StorageProvider, { provide: STORAGE_PROVIDER, useExisting: S3StorageProvider }],
  exports: [ImageService, STORAGE_PROVIDER],
})
export class UploadsModule {}
