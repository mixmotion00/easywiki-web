import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { contentAssetName, IMAGE_TYPES, MAX_MARKDOWN_BYTES, resolveContentPath } from '@easywiki/contracts';
import type {
  CreateChapter, CreatePage, CreateWiki, PageDocument, PageSavePlan, PlanPageSave, ProjectMode,
  ProjectSelection, SavePage, UploadedAsset, Wiki, WikiDocument,
} from '@easywiki/contracts';
import { Marked } from 'marked';
import { ApiError, duplicate, missing } from './errors.js';
import { revisionOf, WikiReader } from './reader.js';
import type { WikiStorage } from './storage.js';

const markdownParser = new Marked({ gfm: true });

export class WikiService extends WikiReader {
  private readonly writes = new Map<string, Promise<void>>();
  private choosingFolder = false;

  constructor(
    private readonly storage: WikiStorage,
    private readonly pickFolder: (mode: ProjectMode) => Promise<string | null>,
    private readonly openFolder: (folder: string) => Promise<void>,
  ) {
    super(storage);
  }

  async getWikiDocument(id: string): Promise<WikiDocument> {
    const wiki = await this.getWiki(id);
    return { ...wiki, draftScope: this.storage.projectDraftScope(id) };
  }

  async revealProject(id: string): Promise<void> {
    await this.getWiki(id);
    await this.openFolder(await this.storage.projectDirectory(id));
  }

  async selectProject(mode: ProjectMode): Promise<ProjectSelection> {
    if (this.choosingFolder) throw new ApiError(409, 'folder_picker_busy', 'Finish the open folder chooser first.');
    this.choosingFolder = true;
    try {
      const folder = await this.pickFolder(mode);
      if (!folder) return null;
      const title = basename(folder).trim().slice(0, 100) || 'Untitled Wiki';
      const initialWiki: Wiki | undefined = mode === 'create'
        ? { schemaVersion: 1, id: `wiki-${randomUUID()}`, title, description: '', chapters: [] }
        : undefined;
      const project = await this.serialize('', () => this.storage.openProject(folder, initialWiki));
      return { id: project.id };
    } finally {
      this.choosingFolder = false;
    }
  }

  createWiki(input: CreateWiki): Promise<Wiki> {
    return this.serialize('', () => this.serialize(input.id, async () => {
      const wiki: Wiki = { schemaVersion: 1, ...input, chapters: [] };
      await this.storage.createWiki(wiki);
      return wiki;
    }));
  }

  createChapter(id: string, input: CreateChapter): Promise<Wiki> {
    return this.serialize(id, async () => {
      const wiki = await this.getWiki(id);
      if (wiki.chapters.some(chapter => chapter.id === input.id)) throw duplicate('A chapter with this slug');
      wiki.chapters.push({ ...input, pages: [] });
      await this.storage.writeWiki(wiki);
      return wiki;
    });
  }

  createPage(id: string, input: CreatePage): Promise<PageDocument> {
    return this.serialize(id, async () => {
      const wiki = await this.getWiki(id);
      const chapter = wiki.chapters.find(item => item.id === input.chapterId);
      if (!chapter) throw missing('Chapter');
      if (this.findPage(wiki, input.id)) throw duplicate('A page with this slug in this wiki');

      const path = `chapters/${chapter.id}/${input.id}.md`;
      if (wiki.chapters.some(item => item.pages.some(page => page.path === path))) throw duplicate('A page at this path');
      const page = { id: input.id, title: input.title, path };
      const markdown = '';
      await this.storage.createMarkdown(id, path, markdown);
      chapter.pages.push(page);
      try {
        await this.storage.writeWiki(wiki);
      } catch (error) {
        throw new ApiError(500, 'page_needs_recovery',
          `The page file ${path} was created, but its manifest could not be updated. Back up the wiki and add the file to wiki.json or move the file before retrying.`,
          { cause: error });
      }
      return { page, markdown, revision: revisionOf(Buffer.from(markdown)) };
    });
  }

  planPageSave(id: string, pageId: string, input: PlanPageSave): Promise<PageSavePlan> {
    return this.serialize(id, async () => {
      const { removeAssets } = await this.prepareSave(id, pageId, input);
      return { removeAssets };
    });
  }

  savePage(id: string, pageId: string, input: SavePage): Promise<PageDocument> {
    return this.serialize(id, async () => {
      const { page, bytes, removeAssets } = await this.prepareSave(id, pageId, input);
      const confirmed = new Set(input.confirmedAssetRemovals);
      if (removeAssets.some(name => !confirmed.has(name))) {
        throw new ApiError(409, 'image_removal_confirmation', 'Image removal needs confirmation. Click Save changes to review the files.');
      }
      await this.storage.writeMarkdown(id, page.path, input.markdown);
      const retainedAssets: string[] = [];
      for (const name of removeAssets) {
        try {
          await this.storage.deleteAsset(id, name);
        } catch {
          retainedAssets.push(name);
        }
      }
      return {
        page, markdown: input.markdown, revision: revisionOf(bytes),
        ...(retainedAssets.length ? { retainedAssets } : {}),
      };
    });
  }

  private async prepareSave(id: string, pageId: string, input: PlanPageSave) {
    const bytes = Buffer.from(input.markdown);
    if (bytes.length > MAX_MARKDOWN_BYTES) throw new ApiError(413, 'file_too_large', 'Markdown exceeds the 512 KiB limit.');
    const wiki = await this.getWiki(id);
    const page = this.findPage(wiki, pageId);
    if (!page) throw missing('Page');
    const current = await this.readPage(id, page);
    if (current.revision !== input.expectedRevision) {
      throw new ApiError(409, 'revision_conflict', 'The saved page changed. Your draft was kept. Load the saved version before reconciling your changes.');
    }
    const candidates = new Set<string>();
    markdownParser.walkTokens(markdownParser.lexer(current.markdown), token => {
      if (token.type !== 'image') return;
      const path = resolveContentPath(page.path, token.href);
      const name = path && contentAssetName(path);
      if (name && !input.markdown.includes(name)) candidates.add(name);
    });
    for (const chapter of wiki.chapters) {
      for (const other of chapter.pages) {
        if (!candidates.size) break;
        if (other.id === pageId) continue;
        try {
          const { markdown } = await this.readPage(id, other);
          // Keep assets mentioned by other saved pages, including links and reference definitions.
          for (const name of candidates) if (markdown.includes(name)) candidates.delete(name);
        } catch {
          // A page we cannot inspect may still use these images.
          candidates.clear();
        }
      }
    }
    const removeAssets: string[] = [];
    for (const name of candidates) if (await this.storage.hasAsset(id, name)) removeAssets.push(name);
    return { page, bytes, removeAssets };
  }

  addAsset(id: string, extension: keyof typeof IMAGE_TYPES, data: Uint8Array): Promise<UploadedAsset> {
    return this.serialize(id, async () => {
      await this.getWiki(id);
      const name = `${randomUUID()}.${extension}`;
      await this.storage.createAsset(id, name, data);
      return { path: `assets/images/${name}` };
    });
  }

  private serialize<T>(wikiId: string, work: () => Promise<T>): Promise<T> {
    const operation = (this.writes.get(wikiId) ?? Promise.resolve()).then(work);
    const settled = operation.then(() => undefined, () => undefined);
    this.writes.set(wikiId, settled);
    void settled.then(() => {
      if (this.writes.get(wikiId) === settled) this.writes.delete(wikiId);
    });
    return operation;
  }
}
