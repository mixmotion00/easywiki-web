import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type { ApiFailure, HostedPageDocument, HostedRepository, WikiDocument, WikiSummary } from '@easywiki/contracts';
import { firstValueFrom } from 'rxjs';

const tokenPart = /^[a-zA-Z0-9_-]{43}$/;
const sessionPattern = /^[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{43}$/;
const key = `easywiki:hosted:${new URL(document.baseURI).pathname}:`;

@Injectable({ providedIn: 'root' })
export class HostedApi {
  private readonly http = inject(HttpClient);
  private session = this.stored('session');
  private readonly signedIn = signal(!!this.session);
  readonly authenticated = this.signedIn.asReadonly();
  private config?: Promise<string>;
  private origin?: string;

  async signIn(returnTo: string) {
    const origin = await this.apiOrigin();
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const verifier = base64url(bytes);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    try {
      sessionStorage.setItem(key + 'verifier', verifier);
      sessionStorage.setItem(key + 'return', returnTo);
    } catch {
      throw new Error('Enable browser session storage before signing in.');
    }
    window.location.assign(origin + '/auth/start?challenge=' + base64url(new Uint8Array(digest)));
  }

  async finishSignIn(ticket: string): Promise<string> {
    const verifier = this.stored('verifier');
    const returnTo = this.stored('return');
    if (!verifier || !tokenPart.test(ticket)) throw new Error('This sign-in link expired. Sign in again.');
    this.clear('verifier');
    this.clear('return');
    const origin = await this.apiOrigin();
    const result = await firstValueFrom(this.http.post<{ session: string }>(origin + '/api/session', { ticket, verifier }));
    if (!sessionPattern.test(result.session)) throw new Error('EasyWiki returned an invalid session. Sign in again.');
    this.session = result.session;
    this.signedIn.set(true);
    try {
      sessionStorage.setItem(key + 'session', this.session);
    } catch {
      // The in-memory session still works until the tab reloads.
    }
    return returnTo?.startsWith('/repo/') ? returnTo : '/';
  }

  async signOut() {
    try {
      await this.request<void>('/api/session/logout', 'POST');
    } finally {
      this.endSession();
    }
  }

  repositories() {
    return this.request<HostedRepository[]>('/api/repos');
  }

  list(repoId: string) {
    return this.request<WikiSummary[]>(this.wikis(repoId));
  }

  wiki(repoId: string, wikiId: string) {
    return this.request<WikiDocument>(this.wikis(repoId) + '/' + encodeURIComponent(wikiId));
  }

  page(repoId: string, wikiId: string, pageId: string) {
    return this.request<HostedPageDocument>(this.wikis(repoId) + '/' + encodeURIComponent(wikiId) + '/pages/' + encodeURIComponent(pageId));
  }

  imageUrl(repoId: string, wikiId: string, name: string, access: string): string | undefined {
    if (!this.origin || !sessionPattern.test(access)) return undefined;
    return `${this.origin}${this.wikis(repoId)}/${encodeURIComponent(wikiId)}/assets/${encodeURIComponent(name)}?access=${access}`;
  }

  private wikis(repoId: string): string {
    return '/api/repos/' + encodeURIComponent(repoId) + '/wikis';
  }

  private async request<T>(path: string, method = 'GET'): Promise<T> {
    const session = this.session;
    if (!session) throw new Error('Sign in with GitHub to continue.');
    const origin = await this.apiOrigin();
    try {
      return await firstValueFrom(this.http.request<T>(method, origin + path, { headers: { Authorization: 'Bearer ' + session } }));
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401 && this.session === session) this.endSession();
      throw error;
    }
  }

  private endSession() {
    this.session = null;
    this.clear('session');
    this.signedIn.set(false);
  }

  private async apiOrigin(): Promise<string> {
    this.config ??= this.loadOrigin();
    try {
      return this.origin = await this.config;
    } catch (error) {
      this.config = undefined;
      throw error;
    }
  }

  private async loadOrigin(): Promise<string> {
    try {
      const configUrl = new URL('easywiki-hosted.json', document.baseURI);
      const config = await firstValueFrom(this.http.get<{ apiOrigin?: string }>(configUrl.href));
      const url = new URL(config.apiOrigin ?? '');
      const local = location.origin === configUrl.origin && ['localhost', '127.0.0.1'].includes(location.hostname) &&
        url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
      if ((url.protocol === 'https:' || local) && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash) {
        return url.origin;
      }
    } catch {
      // A missing or invalid runtime configuration has the same setup fix.
    }
    throw new Error('Set the hosted API origin in easywiki-hosted.json.');
  }

  private stored(name: string): string | null {
    try { return sessionStorage.getItem(key + name); } catch { return null; }
  }

  private clear(name: string) {
    try { sessionStorage.removeItem(key + name); } catch { /* Storage may be unavailable. */ }
  }
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function hostedError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const failure = error.error as ApiFailure | null;
    if (typeof failure?.error?.message === 'string') return failure.error.message;
    return 'The hosted EasyWiki API could not complete the request. Try again.';
  }
  return error instanceof Error ? error.message : 'The request failed. Try again.';
}
