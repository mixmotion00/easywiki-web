import { Location } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { HostedRepository } from '@easywiki/contracts';
import { HostedApi, hostedError } from './hosted-api';
import { IconComponent } from './icon';

@Component({
  selector: 'ew-repositories',
  imports: [IconComponent, RouterLink],
  template: `
    <main id="main-content" class="dashboard" tabindex="-1">
      <section class="workspace-hero" aria-labelledby="repository-title">
        <div class="hero-copy">
          <h1 id="repository-title">{{ api.authenticated() ? 'Choose a repository' : 'Read your GitHub wikis' }}</h1>
          @if (!api.authenticated()) {
            <p>Sign in to open a repository where the EasyWiki GitHub App is installed.</p>
            <button class="button primary" [disabled]="loading()" (click)="signIn()">Sign in with GitHub</button>
          }
        </div>
        <div class="hero-art" aria-hidden="true"><div></div><div></div><div></div></div>
      </section>
      @if (loading()) {
        <p class="state" role="status">{{ api.authenticated() ? 'Loading repositories…' : 'Signing in…' }}</p>
      } @else if (error()) {
        <div class="state">
          <p class="notice error" role="alert">{{ error() }}</p>
          @if (api.authenticated()) { <button class="button" (click)="load()">Try again</button> }
        </div>
      } @else if (api.authenticated()) {
        @if (repositories().length) {
          <section class="library" aria-label="GitHub repositories">
            <div class="wiki-grid">
              @for (repository of repositories(); track repository.id) {
                <a class="wiki-card" [routerLink]="['/repo', repository.id]">
                  <div class="wiki-mark"><ew-icon name="folder"/></div>
                  <div class="wiki-card-copy"><h3>{{ repository.name }}</h3></div>
                </a>
              }
            </div>
          </section>
        } @else {
          <p class="state">No repositories are available. Install the EasyWiki GitHub App on your content repository, then try again.</p>
          <button class="button" (click)="load()">Try again</button>
        }
      }
    </main>
  `,
})
export class RepositoriesComponent {
  readonly api = inject(HostedApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly returnTo = this.route.snapshot.queryParamMap.get('returnTo') ?? '/';
  readonly repositories = signal<HostedRepository[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');

  constructor() {
    void this.open();
  }

  async signIn() {
    await this.run(() => this.api.signIn(this.returnTo));
  }

  async load() {
    await this.run(async () => this.repositories.set(await this.api.repositories()));
  }

  private async open() {
    const query = this.route.snapshot.queryParamMap;
    const ticket = query.get('ticket');
    if (ticket) {
      // Remove the one-time ticket from the address before contacting the API.
      this.location.replaceState('/');
      await this.run(async () => {
        const target = await this.api.finishSignIn(ticket);
        if (target !== '/') await this.router.navigateByUrl(target, { replaceUrl: true });
        else this.repositories.set(await this.api.repositories());
      });
    } else if (query.has('authError')) {
      this.error.set('GitHub sign-in did not complete. Try again.');
    } else if (this.api.authenticated()) {
      await this.load();
    }
  }

  private async run(action: () => Promise<void>) {
    this.loading.set(true);
    this.error.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(hostedError(error));
    } finally {
      this.loading.set(false);
    }
  }
}
