import type { Wiki } from '@easywiki/contracts';

export interface WikiReadStorage {
  listWikiIds(): Promise<string[]>;
  readWiki(id: string): Promise<Wiki>;
  readMarkdown(wikiId: string, path: string): Promise<Uint8Array>;
  readAsset(wikiId: string, name: string): Promise<Uint8Array>;
}

export interface WikiStorage extends WikiReadStorage {
  openProject(folder: string, initialWiki?: Wiki): Promise<Wiki>;
  projectDraftScope(id: string): string | undefined;
  projectDirectory(id: string): Promise<string>;
  createWiki(wiki: Wiki): Promise<void>;
  writeWiki(wiki: Wiki): Promise<void>;
  createMarkdown(wikiId: string, path: string, markdown: string): Promise<void>;
  writeMarkdown(wikiId: string, path: string, markdown: string): Promise<void>;
  createAsset(wikiId: string, name: string, data: Uint8Array): Promise<void>;
  hasAsset(wikiId: string, name: string): Promise<boolean>;
  deleteAsset(wikiId: string, name: string): Promise<void>;
}
