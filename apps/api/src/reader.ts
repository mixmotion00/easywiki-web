import { createHash } from 'node:crypto';
import { slugSchema } from '@easywiki/contracts';
import type { Page, PageDocument, Wiki, WikiSummary } from '@easywiki/contracts';
import { ApiError, missing } from './errors.js';
import type { WikiReadStorage } from './storage.js';

export const revisionOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export class WikiReader {
  constructor(private readonly source: WikiReadStorage) {}

  async listWikis(): Promise<WikiSummary[]> {
    const summaries: WikiSummary[] = [];
    for (const id of await this.source.listWikiIds()) {
      if (!slugSchema.safeParse(id).success) continue;
      try {
        const { title, description, chapters } = await this.getWiki(id);
        summaries.push({
          id, title, description,
          chapterCount: chapters.length,
          pageCount: chapters.reduce((total, chapter) => total + chapter.pages.length, 0),
        });
      } catch (error) {
        if (!(error instanceof ApiError) || ![403, 404, 413, 422].includes(error.statusCode)) throw error;
      }
    }
    return summaries;
  }

  getWiki(id: string): Promise<Wiki> {
    return this.source.readWiki(id);
  }

  async getPage(id: string, pageId: string): Promise<PageDocument> {
    const page = this.findPage(await this.getWiki(id), pageId);
    if (!page) throw missing('Page');
    return this.readPage(id, page);
  }

  async getAsset(id: string, name: string): Promise<Uint8Array> {
    await this.getWiki(id);
    return this.source.readAsset(id, name);
  }

  protected findPage(wiki: Wiki, id: string): Page | undefined {
    return wiki.chapters.flatMap(chapter => chapter.pages).find(page => page.id === id);
  }

  protected async readPage(id: string, page: Page): Promise<PageDocument> {
    const bytes = await this.source.readMarkdown(id, page.path);
    let markdown: string;
    try {
      markdown = decoder.decode(bytes);
    } catch (error) {
      throw new ApiError(422, 'invalid_markdown', 'The page must be stored as UTF-8 text.', { cause: error });
    }
    return { page, markdown, revision: revisionOf(bytes) };
  }
}
