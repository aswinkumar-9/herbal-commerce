import { Module } from '@nestjs/common';
import { MediaStorage } from './media-storage';
import { PrivateMediaStorage } from './private-media-storage';

// Uploaded files (ADR 0023): those the shop shows, and those only staff
// see, such as the photos sent with returns (part 16A, ADR 0050).
@Module({
  providers: [MediaStorage, PrivateMediaStorage],
  exports: [MediaStorage, PrivateMediaStorage],
})
export class MediaModule {}
