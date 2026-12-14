import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { wikiSchema } from '@easywiki/contracts';
import guideImage from '../../../content/easywiki-guide/assets/images/wiki-layout.svg';
import guideManifest from '../../../content/easywiki-guide/wiki.json';
import reference from '../../../content/easywiki-guide/chapters/getting-started/how-to-use-easywiki.md';
import practice from '../../../content/easywiki-guide/chapters/getting-started/markdown-practice.md';
import { hostedMode } from './app-mode';
import { ArticleComponent } from './article';

const guide = wikiSchema.parse(guideManifest);
const guidePages = guide.chapters.flatMap(chapter => chapter.pages);
const markdownByPage = new Map([['how-to-use-easywiki', reference], ['markdown-practice', practice]]);

@Component({
  selector: 'ew-guide',
  imports: [ArticleComponent, RouterLink, RouterLinkActive],
  template: `
    <main id="main-content" class="dashboard" tabindex="-1">
      <header class="page-heading">
        <h1>{{ page().title }}</h1>
        <div class="mode-control" role="group" aria-label="Guide view">
          <button [attr.aria-pressed]="!showSource()" (click)="showSource.set(false)">Rendered</button>
          <button [attr.aria-pressed]="showSource()" (click)="showSource.set(true)">Markdown source</button>
        </div>
      </header>
      <nav class="guide-links" aria-label="Guide pages">
        @for (item of pages; track item.id) {
          <a class="button" [routerLink]="['/guide', item.id]" routerLinkActive="active" ariaCurrentWhenActive="page">
            {{ item.title }}
          </a>
        }
      </nav>
      @if (showSource()) {
        <pre class="guide-source"><code>{{ markdown() }}</code></pre>
      } @else {
        <ew-article [markdown]="markdown()" [wiki]="wiki" [page]="page()" wikiRouteOverride="/guide"
          [bundledAssets]="assets"/>
      }
    </main>
  `,
})
export class GuideComponent {
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  readonly pages = guidePages;
  readonly wiki = guide;
  readonly assets = new Map([['assets/images/wiki-layout.svg', hostedMode
    ? new URL(guideImage, document.baseURI).href : new URL(guideImage, document.baseURI).pathname]]);
  readonly showSource = signal(false);
  readonly page = computed(() => this.pages.find(item => item.id === this.params().get('pageId')) ?? this.pages[0]);
  readonly markdown = computed(() => markdownByPage.get(this.page().id) ?? '');
}
