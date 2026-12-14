import {
  assetNameSchema, markdownPathSchema, MAX_IMAGE_BYTES, MAX_MANIFEST_BYTES, MAX_MARKDOWN_BYTES, slugSchema, wikiSchema,
} from '@easywiki/contracts';
import type { Wiki } from '@easywiki/contracts';
import { z } from 'zod';
import { ApiError, missing, unsafe } from './errors.js';
import type { WikiReadStorage } from './storage.js';

const api = 'https://api.github.com';
const oid = z.string().regex(/^[0-9a-f]{40}$/);
const githubRepository = z.object({
  id: z.int().positive(),
  full_name: z.string().regex(/^[a-z\d-]+\/[a-z\d_.-]+$/i),
  default_branch: z.string().min(1).max(1024),
});
type Repository = z.infer<typeof githubRepository>;
const installations = z.object({ installations: z.array(z.object({ id: z.int().positive() })) });
const repositories = z.object({ repositories: z.array(githubRepository) });
const treeSchema = z.object({
  tree: z.array(z.object({ path: z.string(), type: z.string(), mode: z.string(), sha: oid, size: z.int().nonnegative().optional() })),
  truncated: z.boolean(),
});
const cacheDuration = 30_000;

export class GitHubAccount {
  private repoList?: { until: number; value: Promise<Repository[]> };
  private readonly sources = new Map<number, { until: number; storage: GitHubStorage }>();

  constructor(private readonly token: string, private readonly fetcher: typeof fetch) {}

  async request(path: string, accept = 'application/vnd.github+json'): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(api + path, {
        headers: { Authorization: `Bearer ${this.token}`, Accept: accept, 'X-GitHub-Api-Version': '2026-03-10' },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ApiError(502, 'github_unavailable', 'GitHub could not be reached. Try again.');
    }
    if (response.ok) return response;
    await response.body?.cancel();
    if (response.status === 401) throw new ApiError(401, 'session_expired', 'Your GitHub session ended. Sign in again.');
    if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
      throw new ApiError(429, 'github_rate_limit', 'GitHub is rate limiting requests. Try again later.');
    }
    if (response.status === 403 || response.status === 404) throw missing('GitHub content');
    if (response.status === 409 && path.includes('/git/trees/')) {
      throw new ApiError(409, 'github_empty_repo', 'The repository is empty.');
    }
    throw new ApiError(502, 'github_unavailable', 'GitHub could not complete this request. Try again.');
  }

  async json<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    try {
      return schema.parse(await response.json());
    } catch {
      throw new ApiError(502, 'github_response_invalid', 'GitHub returned an unexpected response.');
    }
  }

  async listRepositories(refresh = false): Promise<Repository[]> {
    if (!refresh && this.repoList && this.repoList.until > Date.now()) return this.repoList.value;
    const value = this.loadRepositories();
    this.repoList = { until: Date.now() + cacheDuration, value };
    try {
      return await value;
    } catch (error) {
      if (this.repoList?.value === value) this.repoList = undefined;
      throw error;
    }
  }

  async storage(id: number): Promise<GitHubStorage> {
    const repository = (await this.listRepositories()).find(repo => repo.id === id);
    if (!repository) throw missing('Repository');
    const current = this.sources.get(id);
    if (current && current.until > Date.now()) return current.storage;
    if (this.sources.size >= 16) this.sources.delete(this.sources.keys().next().value!);
    const storage = new GitHubStorage(this, repository);
    this.sources.set(id, { until: Date.now() + cacheDuration, storage });
    return storage;
  }

  private async loadRepositories(): Promise<Repository[]> {
    const found = new Map<number, Repository>();
    for await (const data of this.pages('/user/installations', installations)) {
      for (const installation of data.installations) {
        for await (const page of this.pages(`/user/installations/${installation.id}/repositories`, repositories)) {
          for (const repository of page.repositories) found.set(repository.id, repository);
        }
      }
    }
    return [...found.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
  }

  private async *pages<T>(path: string, schema: z.ZodType<T>): AsyncGenerator<T> {
    for (let page = 1; ; page++) {
      const response = await this.request(`${path}?per_page=100&page=${page}`);
      yield await this.json(response, schema);
      if (!response.headers.get('link')?.includes('rel="next"')) return;
    }
  }
}

type BlobEntry = { sha: string; size: number };

class GitHubStorage implements WikiReadStorage {
  private readonly root: string;
  private tree?: Promise<Map<string, BlobEntry>>;
  private readonly manifests = new Map<string, Promise<Wiki>>();

  constructor(private readonly account: GitHubAccount, private readonly repository: Repository) {
    this.root = `/repos/${repository.full_name.split('/').map(encodeURIComponent).join('/')}`;
  }

  async listWikiIds(): Promise<string[]> {
    const ids: string[] = [];
    for (const path of (await this.files()).keys()) {
      const [id, file, extra] = path.split('/');
      if (file === 'wiki.json' && extra === undefined && slugSchema.safeParse(id).success) ids.push(id);
    }
    return ids.sort((a, b) => a.localeCompare(b));
  }

  async readWiki(id: string): Promise<Wiki> {
    const cached = this.manifests.get(id);
    if (cached) return cached;
    const result = this.manifest(id);
    this.manifests.set(id, result);
    try {
      return await result;
    } catch (error) {
      this.manifests.delete(id);
      throw error;
    }
  }

  readMarkdown(id: string, path: string): Promise<Buffer> {
    if (!markdownPathSchema.safeParse(path).success) throw unsafe();
    return this.read(id, path, MAX_MARKDOWN_BYTES);
  }

  readAsset(id: string, name: string): Promise<Buffer> {
    if (!assetNameSchema.safeParse(name).success) throw unsafe();
    return this.read(id, `assets/images/${name}`, MAX_IMAGE_BYTES);
  }

  private async manifest(id: string): Promise<Wiki> {
    const bytes = await this.read(id, 'wiki.json', MAX_MANIFEST_BYTES);
    try {
      const manifest = wikiSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
      if (manifest.id === id) return manifest;
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof TypeError || error instanceof z.ZodError)) throw error;
    }
    throw new ApiError(422, 'invalid_manifest', 'This wiki needs a valid version 1 wiki.json matching its folder name.');
  }

  private async read(id: string, path: string, maxBytes: number): Promise<Buffer> {
    if (!slugSchema.safeParse(id).success) throw unsafe();
    const entry = (await this.files()).get(`${id}/${path}`);
    if (!entry) throw missing('Wiki file');
    if (entry.size > maxBytes) throw new ApiError(413, 'file_too_large', 'This wiki file exceeds the size limit.');
    const response = await this.account.request(`${this.root}/git/blobs/${entry.sha}`, 'application/vnd.github.raw+json');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length !== entry.size) throw new ApiError(502, 'github_response_invalid', 'GitHub returned an unexpected file size.');
    return bytes;
  }

  private async files(): Promise<Map<string, BlobEntry>> {
    this.tree ??= this.loadTree();
    try {
      return await this.tree;
    } catch (error) {
      this.tree = undefined;
      throw error;
    }
  }

  private async loadTree(): Promise<Map<string, BlobEntry>> {
    let response: Response;
    try {
      response = await this.account.request(`${this.root}/git/trees/${encodeURIComponent(this.repository.default_branch)}?recursive=1`);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'github_empty_repo') return new Map();
      throw error;
    }
    const result = await this.account.json(response, treeSchema);
    if (result.truncated) throw new ApiError(422, 'repository_too_large', 'GitHub truncated the repository file list. Use a smaller content repository.');
    const files = new Map<string, BlobEntry>();
    for (const { path, sha, size, type, mode } of result.tree) {
      if (type === 'blob' && (mode === '100644' || mode === '100755') && size !== undefined) files.set(path, { sha, size });
    }
    return files;
  }
}
