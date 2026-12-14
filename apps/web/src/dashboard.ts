import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { WikiSummary } from '@easywiki/contracts';
import { WikiApi, apiError } from './api';
import { HostedApi, hostedError } from './hosted-api';
import { IconComponent } from './icon';
import { ProjectNavigation } from './project-navigation';

@Component({
  selector: 'ew-dashboard',
  imports: [IconComponent, RouterLink],
  template: `
    <main id="main-content" class="dashboard" tabindex="-1">
      <section class="workspace-hero" aria-labelledby="workspace-title">
        <div class="hero-copy">
          @if (repoId()) {
            <h1 id="workspace-title">Repository wikis</h1>
            <a class="button" routerLink="/"><ew-icon name="folder"/> Repositories</a>
          } @else {
            <h1 id="workspace-title">Your knowledge<br class="hero-break"> workspace</h1>
            <p>Choose an empty folder to start a wiki, or open a project folder containing <code>wiki.json</code>.</p>
            <button class="button primary" (click)="projects.select('create')" [disabled]="projects.selecting()"><ew-icon name="plus"/> Create Wiki Project</button>
          }
        </div>
        <div class="hero-art" aria-hidden="true"><div></div><div></div><div></div></div>
      </section>
      <section class="library" aria-labelledby="wikis-title">
        <div class="library-heading">
          <h2 id="wikis-title">Wikis</h2>
          @if (!loading() && !error()) { <span>{{ wikis().length }} {{ wikis().length === 1 ? 'wiki' : 'wikis' }}</span> }
        </div>
        @if (loading()) {
          <p class="state" role="status">Loading wikis…</p>
        } @else if (error()) {
          <div class="state"><p class="notice error" role="alert">{{ error() }}</p><button class="button" (click)="load()">Try again</button></div>
        } @else if (!wikis().length) {
          <div class="state"><p>{{ repoId() ? 'No wiki folders with a valid wiki.json were found.' : 'Opened wikis appear here.' }}</p></div>
        } @else {
          <div class="wiki-grid">
            @for (wiki of wikis(); track wiki.id; let index = $index) {
              <a class="wiki-card" [class.alternate]="index % 2 === 1" [routerLink]="wikiLink(wiki.id)">
                <div class="wiki-mark"><ew-icon [name]="index % 2 === 1 ? 'layers' : 'book'"/></div>
                <div class="wiki-card-copy">
                  <h3>{{ wiki.title }}</h3>
                  @if (wiki.description) { <p>{{ wiki.description }}</p> }
                </div>
                <div class="wiki-metadata">
                  <span><ew-icon name="folder"/> {{ wiki.chapterCount }} {{ wiki.chapterCount === 1 ? 'chapter' : 'chapters' }}</span>
                  <span><ew-icon name="file"/> {{ wiki.pageCount }} {{ wiki.pageCount === 1 ? 'page' : 'pages' }}</span>
                </div>
              </a>
            }
          </div>
        }
      </section>
    </main>
  `,
})
export class DashboardComponent {
  readonly projects = inject(ProjectNavigation);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly wikis = signal<WikiSummary[]>([]);
  readonly repoId = signal<string | null>(null);
  private readonly api = inject(WikiApi);
  private readonly github = inject(HostedApi);
  private loadId = 0;

  constructor() {
    inject(ActivatedRoute).paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
      this.repoId.set(params.get('repoId'));
      void this.load();
    });
  }

  wikiLink(id: string): string[] {
    const repo = this.repoId();
    return repo ? ['/repo', repo, 'wiki', id] : ['/wiki', id];
  }

  async load() {
    const id = ++this.loadId;
    const repo = this.repoId();
    this.loading.set(true);
    this.error.set('');
    try {
      const list = await (repo ? this.github.list(repo) : this.api.list());
      if (id === this.loadId) this.wikis.set(list);
    } catch (error) {
      if (id === this.loadId) this.error.set(repo ? hostedError(error) : apiError(error).message);
    } finally {
      if (id === this.loadId) this.loading.set(false);
    }
  }
}
