import { ConfigService } from '@nestjs/config';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Env } from '../config/env';
import {
  PRIVATE_INSIDE_PUBLIC,
  PrivateMediaStorage,
} from './private-media-storage';

const NAME = 'returns/3f2b8c1d-5e6a-4b7c-8d9e-0f1a2b3c4d5e-large.webp';

function storageFor(privateDir: string, mediaDir: string) {
  const settings: Record<string, string> = {
    PRIVATE_MEDIA_DIR: privateDir,
    MEDIA_DIR: mediaDir,
  };
  const config = { get: (key: string) => settings[key] };
  return new PrivateMediaStorage(config as unknown as ConfigService<Env, true>);
}

describe('PrivateMediaStorage', () => {
  let root: string;
  let directory: string;
  let storage: PrivateMediaStorage;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'private-media-test-'));
    directory = join(root, 'private');
    storage = storageFor(directory, join(root, 'media'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('saves a file in a folder it makes, never replacing one', async () => {
    await storage.save(NAME, Buffer.from('first'));

    await expect(readFile(join(directory, NAME), 'utf8')).resolves.toBe(
      'first',
    );
    expect(storage.directory).toBe(directory);
    await expect(
      storage.save(NAME, Buffer.from('second')),
    ).rejects.toMatchObject({ code: 'EEXIST' });
    await expect(readFile(join(directory, NAME), 'utf8')).resolves.toBe(
      'first',
    );
  });

  it('reads a file for staff, and answers null for one not there (part 16B)', async () => {
    await storage.save(NAME, Buffer.from('photo'));

    await expect(storage.read(NAME)).resolves.toEqual(Buffer.from('photo'));
    await storage.remove(NAME);
    await expect(storage.read(NAME)).resolves.toBeNull();
    await expect(storage.read('../outside.webp')).rejects.toThrow();
  });

  it('deletes a file, and one already gone is fine', async () => {
    await storage.save(NAME, Buffer.from('photo'));

    await storage.remove(NAME);
    await expect(readFile(join(directory, NAME))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(storage.remove(NAME)).resolves.toBeUndefined();
  });

  it('takes only names the API makes, so none leads out of the folder', async () => {
    await writeFile(join(root, 'keep.webp'), 'not to be deleted');
    for (const name of [
      '../keep.webp',
      'returns/../../keep.webp',
      '.hidden.webp',
      'returns\\x.webp',
      '',
    ]) {
      await expect(storage.save(name, Buffer.from('x'))).rejects.toThrow(
        'Not a media file name',
      );
      await expect(storage.remove(name)).rejects.toThrow(
        'Not a media file name',
      );
    }
    await expect(readFile(join(root, 'keep.webp'), 'utf8')).resolves.toBe(
      'not to be deleted',
    );
  });

  it('refuses a folder that MEDIA_DIR serves, holds or is', () => {
    const media = join(root, 'media');
    for (const privateDir of [
      join(media, 'private'),
      join(media, 'a', 'b'),
      join(media, '..private'),
      media,
      root,
    ]) {
      expect(() => storageFor(privateDir, media)).toThrow(
        PRIVATE_INSIDE_PUBLIC,
      );
    }
  });

  it('takes a folder beside MEDIA_DIR, even one whose name starts the same', () => {
    const media = join(root, 'media');
    for (const privateDir of [
      join(root, 'private'),
      join(root, 'media-private'),
      join(root, '..media'),
    ]) {
      expect(() => storageFor(privateDir, media)).not.toThrow();
    }
  });
});
