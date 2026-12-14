import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { MAX_IMAGE_BYTES, MAX_MANIFEST_BYTES, MAX_MARKDOWN_BYTES, wikiSchema } from '@easywiki/contracts';
import type { Wiki } from '@easywiki/contracts';
import { ApiError, duplicate, hasCode, missing, unsafe } from './errors.js';
import type { WikiStorage } from './storage.js';

const safeSegment = /^[a-z0-9][a-z0-9.-]{0,239}$/;

function inside(root: string, target: string): boolean {
  const rest = relative(root, target);
  return rest !== '..' && !rest.startsWith('..' + sep) && !isAbsolute(rest);
}

async function inspect(path: string) {
  try {
    const entry = await lstat(path);
    if (entry.isSymbolicLink()) throw unsafe();
    return entry;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  }
}

async function atomicWrite(target: string, data: string | Uint8Array, exclusive: boolean): Promise<void> {
  const temp = join(dirname(target), `.easywiki-${randomUUID()}.tmp`);
  const file = await open(temp, 'wx');
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    if (exclusive) {
      try {
        // Linking the completed temporary file publishes it atomically without clobbering.
        await link(temp, target);
      } catch (error) {
        if (hasCode(error, 'EEXIST')) throw duplicate('A file at this path');
        throw error;
      }
    } else {
      const entry = await inspect(target);
      if (!entry?.isFile()) throw unsafe();
      await rename(temp, target);
    }
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

export class FilesystemStorage implements WikiStorage {
  private readonly projects = new Map<string, string>();

  private constructor(private readonly root: string) {}

  static async open(contentRoot: string): Promise<FilesystemStorage> {
    const path = resolve(contentRoot);
    await mkdir(path, { recursive: true });
    return new FilesystemStorage(await realpath(path));
  }

  async listWikiIds(): Promise<string[]> {
    const entries = await readdir(this.root, { withFileTypes: true });
    return [...new Set([...this.projects.keys(), ...entries.filter(entry => entry.isDirectory()).map(entry => entry.name)])]
      .sort((a, b) => a.localeCompare(b));
  }

  async openProject(folder: string, initialWiki?: Wiki): Promise<Wiki> {
    if (!isAbsolute(folder) || !(await inspect(folder))?.isDirectory()) throw missing('Project folder');
    const directory = await realpath(folder);
    if (initialWiki && (await readdir(directory)).length) {
      throw new ApiError(409, 'folder_not_empty', 'Choose an empty folder to create a wiki project.');
    }
    const wiki = initialWiki ?? await this.readManifest(directory);
    const current = this.projects.get(wiki.id);
    const managed = join(this.root, wiki.id);
    if ((current && current !== directory) || (managed !== directory && await inspect(managed))) {
      throw duplicate('A wiki with this project ID');
    }
    if ([...this.projects].some(([id, path]) => id !== wiki.id && path === directory)) {
      throw new ApiError(409, 'project_id_changed', 'The project ID changed. Restart EasyWiki before opening this folder again.');
    }
    if (initialWiki) {
      if (await realpath(directory) !== directory) throw unsafe();
      if ((await readdir(directory)).length) {
        throw new ApiError(409, 'folder_not_empty', 'Choose an empty folder to create a wiki project.');
      }
      await atomicWrite(join(directory, 'wiki.json'), this.serialize(wiki), true);
    }
    if (directory !== managed) this.projects.set(wiki.id, directory);
    return wiki;
  }

  projectDraftScope(id: string): string | undefined {
    const directory = this.projects.get(id);
    return directory && createHash('sha256').update(directory).digest('hex');
  }

  async readWiki(id: string): Promise<Wiki> {
    const wiki = await this.readManifest(this.directory(id));
    if (wiki.id !== id) {
      throw new ApiError(422, 'invalid_manifest', 'The wiki ID differs from the one EasyWiki opened.');
    }
    return wiki;
  }

  private async readManifest(directory: string): Promise<Wiki> {
    const bytes = await this.read(directory, 'wiki.json', MAX_MANIFEST_BYTES, 'Project manifest (wiki.json)');
    try {
      const parsed = wikiSchema.safeParse(JSON.parse(bytes.toString('utf8')));
      if (parsed.success) return parsed.data;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    throw new ApiError(422, 'invalid_manifest', 'The project needs a valid version 1 wiki.json manifest.');
  }

  async createWiki(wiki: Wiki): Promise<void> {
    if (this.projects.has(wiki.id)) throw duplicate('A wiki with this project ID');
    const path = join(this.root, this.segment(wiki.id));
    try {
      await mkdir(path);
    } catch (error) {
      if (hasCode(error, 'EEXIST')) throw duplicate('A wiki with this slug');
      throw error;
    }
    try {
      await atomicWrite(join(path, 'wiki.json'), this.serialize(wiki), true);
    } catch (error) {
      // Only remove the empty directory we just created.
      await rmdir(path).catch(() => undefined);
      throw error;
    }
  }

  async writeWiki(wiki: Wiki): Promise<void> {
    await atomicWrite(await this.file(wiki.id, 'wiki.json'), this.serialize(wiki), false);
  }

  readMarkdown(wikiId: string, path: string): Promise<Uint8Array> {
    return this.read(this.directory(wikiId), path, MAX_MARKDOWN_BYTES, 'Page file');
  }

  async createMarkdown(wikiId: string, path: string, markdown: string): Promise<void> {
    await atomicWrite(await this.file(wikiId, path, true), markdown, true);
  }

  async writeMarkdown(wikiId: string, path: string, markdown: string): Promise<void> {
    await atomicWrite(await this.file(wikiId, path), markdown, false);
  }

  readAsset(wikiId: string, name: string): Promise<Uint8Array> {
    const asset = this.segment(name);
    return this.read(this.directory(wikiId), 'assets/images/' + asset, MAX_IMAGE_BYTES, 'Image');
  }

  async createAsset(wikiId: string, name: string, data: Uint8Array): Promise<void> {
    const asset = this.segment(name);
    await atomicWrite(await this.file(wikiId, 'assets/images/' + asset, true), data, true);
  }

  async hasAsset(wikiId: string, name: string): Promise<boolean> {
    try {
      return !!await inspect(await this.file(wikiId, 'assets/images/' + this.segment(name)));
    } catch (error) {
      if (hasCode(error, 'ENOENT') || (error instanceof ApiError && [403, 404].includes(error.statusCode))) return false;
      throw error;
    }
  }

  async deleteAsset(wikiId: string, name: string): Promise<void> {
    try {
      await unlink(await this.file(wikiId, 'assets/images/' + this.segment(name)));
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error;
    }
  }

  async projectDirectory(id: string): Promise<string> {
    const directory = this.directory(id);
    if (!(await inspect(directory))?.isDirectory()) throw missing('Project folder');
    if (await realpath(directory) !== directory) throw unsafe();
    return directory;
  }

  private serialize(wiki: Wiki): string {
    const json = JSON.stringify(wiki, null, 2) + '\n';
    if (Buffer.byteLength(json) > MAX_MANIFEST_BYTES) {
      throw new ApiError(413, 'manifest_limit', 'This wiki has reached the manifest size limit.');
    }
    return json;
  }

  private segment(value: string): string {
    if (!safeSegment.test(value) || value.includes('..')) throw unsafe();
    return value;
  }

  private directory(wikiId: string): string {
    return this.projects.get(wikiId) ?? join(this.root, this.segment(wikiId));
  }

  private file(wikiId: string, relativePath: string, makeParents = false): Promise<string> {
    return this.contentFile(this.directory(wikiId), relativePath, makeParents);
  }

  private async contentFile(wiki: string, relativePath: string, makeParents = false): Promise<string> {
    const segments = relativePath.split('/').map(segment => this.segment(segment));
    const name = segments.pop()!;
    if (!(await inspect(wiki))?.isDirectory()) throw missing('Wiki');
    if (await realpath(wiki) !== wiki) throw unsafe();

    let parent = wiki;
    for (const segment of segments) {
      parent = join(parent, segment);
      let entry = await inspect(parent);
      if (!entry && makeParents) {
        try {
          await mkdir(parent);
        } catch (error) {
          if (!hasCode(error, 'EEXIST')) throw error;
        }
        entry = await inspect(parent);
      }
      if (!entry) throw missing('Content directory');
      if (!entry.isDirectory() || !inside(wiki, await realpath(parent))) throw unsafe();
    }
    const target = join(parent, basename(name));
    const entry = await inspect(target);
    if (entry && (!entry.isFile() || !inside(wiki, await realpath(target)))) throw unsafe();
    return target;
  }

  private async read(directory: string, relativePath: string, maxBytes: number, item: string): Promise<Buffer> {
    try {
      const path = await this.contentFile(directory, relativePath);
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        const stat = await file.stat();
        if (!stat.isFile()) throw unsafe();
        if (stat.size > maxBytes) throw new ApiError(413, 'file_too_large', `${item} exceeds the size limit.`);
        const bytes = Buffer.allocUnsafe(stat.size + 1);
        let total = 0;
        while (total < bytes.length) {
          const { bytesRead } = await file.read(bytes, total, bytes.length - total, null);
          if (bytesRead === 0) break;
          total += bytesRead;
        }
        if (total > stat.size) throw new ApiError(409, 'file_changed', `${item} changed while being read. Try again.`);
        return bytes.subarray(0, total);
      } finally {
        await file.close();
      }
    } catch (error) {
      if (hasCode(error, 'ENOENT')) throw missing(item);
      if (hasCode(error, 'ELOOP')) throw unsafe();
      throw error;
    }
  }
}
