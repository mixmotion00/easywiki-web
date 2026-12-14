import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  ApiFailure, CreateChapter, CreatePage, PageDocument, PageSavePlan, PlanPageSave, ProjectMode, ProjectSelection, SavePage, UploadedAsset,
  Wiki, WikiDocument, WikiSummary,
} from '@easywiki/contracts';
import { firstValueFrom } from 'rxjs';

const root = '/api/wikis';
const wikiUrl = (wikiId: string) => `${root}/${encodeURIComponent(wikiId)}`;
const pageUrl = (wikiId: string, pageId: string) => `${wikiUrl(wikiId)}/pages/${encodeURIComponent(pageId)}`;

@Injectable({ providedIn: 'root' })
export class WikiApi {
  private readonly http = inject(HttpClient);

  list() {
    return firstValueFrom(this.http.get<WikiSummary[]>(root));
  }

  wiki(wikiId: string) {
    return firstValueFrom(this.http.get<WikiDocument>(wikiUrl(wikiId)));
  }

  selectProject(mode: ProjectMode) {
    return firstValueFrom(this.http.post<ProjectSelection>('/api/projects/select', { mode }));
  }

  openFolder(wikiId: string) {
    return firstValueFrom(this.http.post<void>(`${wikiUrl(wikiId)}/open-folder`, {}));
  }

  createChapter(wikiId: string, input: CreateChapter) {
    return firstValueFrom(this.http.post<Wiki>(`${wikiUrl(wikiId)}/chapters`, input));
  }

  createPage(wikiId: string, input: CreatePage) {
    return firstValueFrom(this.http.post<PageDocument>(`${wikiUrl(wikiId)}/pages`, input));
  }

  page(wikiId: string, pageId: string) {
    return firstValueFrom(this.http.get<PageDocument>(pageUrl(wikiId, pageId)));
  }

  planSave(wikiId: string, pageId: string, input: PlanPageSave) {
    return firstValueFrom(this.http.post<PageSavePlan>(`${pageUrl(wikiId, pageId)}/save-plan`, input));
  }

  savePage(wikiId: string, pageId: string, input: SavePage) {
    return firstValueFrom(this.http.put<PageDocument>(pageUrl(wikiId, pageId), input));
  }

  upload(wikiId: string, file: File) {
    const form = new FormData();
    form.append('image', file);
    return firstValueFrom(this.http.post<UploadedAsset>(`${wikiUrl(wikiId)}/assets`, form));
  }
}

export function apiError(error: unknown): { code: string; message: string } {
  if (error instanceof HttpErrorResponse) {
    const failure = error.error as ApiFailure | null;
    if (typeof failure?.error?.message === 'string') return failure.error;
    if (error.status === 0 || [502, 503, 504].includes(error.status)) {
      return { code: 'offline', message: 'The local API could not be reached. Check that EasyWiki is running and try again.' };
    }
    return { code: 'request_failed', message: 'The local request failed. Check the API log and try again.' };
  }
  return { code: 'unknown', message: error instanceof Error ? error.message : 'Something went wrong. Try again.' };
}
