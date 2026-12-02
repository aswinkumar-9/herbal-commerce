import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Env } from '../config/env';
import { checkMediaName } from './media-storage';

export const PRIVATE_INSIDE_PUBLIC =
  'PRIVATE_MEDIA_DIR must be a folder apart from MEDIA_DIR, whose files are all served at /media';

// Keeps files only staff may see, such as the photos sent with returns
// (part 16A, ADR 0050). On a laptop they are files in PRIVATE_MEDIA_DIR,
// which nothing serves: never inside MEDIA_DIR, or the other way round,
// as every file there is served at /media. When the API is deployed, a
// private bucket takes this class's place, with the same methods.
@Injectable()
export class PrivateMediaStorage {
  // The folder, as a full path.
  readonly directory: string;

  constructor(config: ConfigService<Env, true>) {
    this.directory = resolve(config.get('PRIVATE_MEDIA_DIR', { infer: true }));
    const served = resolve(config.get('MEDIA_DIR', { infer: true }));
    if (isWithin(this.directory, served) || isWithin(served, this.directory)) {
      throw new Error(PRIVATE_INSIDE_PUBLIC);
    }
  }

  // Saves a new file. It never replaces one: each file has a new name.
  async save(name: string, data: Buffer): Promise<void> {
    const path = this.pathOf(name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data, { flag: 'wx' });
  }

  // A file, for staff to see, or null when there is none.
  async read(name: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathOf(name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  // Deletes a file. One that is already gone is fine.
  async remove(name: string): Promise<void> {
    await rm(this.pathOf(name), { force: true });
  }

  private pathOf(name: string): string {
    checkMediaName(name);
    return join(this.directory, name);
  }
}

// Whether a path is the folder itself or anywhere inside it: the way
// there neither climbs out nor starts somewhere else. A folder's own name
// may start with two dots.
function isWithin(path: string, folder: string): boolean {
  const way = relative(folder, path);
  return !(way === '..' || way.startsWith(`..${sep}`) || isAbsolute(way));
}
