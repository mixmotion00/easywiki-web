import { Location, NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Router } from '@angular/router';
import type { Page, Wiki } from '@easywiki/contracts';
import { hostedMode } from './app-mode';
import { assetUrl } from './content-paths';
import { IconComponent } from './icon';
import { renderMarkdown } from './markdown';

@Component({
  selector: 'ew-article',
  imports: [NgComponentOutlet, IconComponent],
  template: `
    <div class="article-grid">
      <div class="markdown" (click)="follow($event)">
        @for (block of blocks(); track $index) {
          @switch (block.kind) {
            @case ('html') { <div [innerHTML]="block.html"></div> }
            @case ('visual') { <ng-container *ngComponentOutlet="block.component; inputs: block.inputs"/> }
            @case ('visual-error') { <p class="notice visual-error"><ew-icon name="picture"/> {{ block.message }}</p> }
          }
        } @empty {
          <p class="empty-article">This page is empty.</p>
        }
      </div>
      @if (headings().length) {
        <nav class="on-this-page" aria-label="On this page">
          <h2>On this page</h2>
          <ul>
            @for (heading of headings(); track heading.id) {
              <li [class.subheading]="heading.depth > 2">
                <a [href]="pageHref() + '#' + heading.id" (click)="visit($event, heading.id)">{{ heading.title }}</a>
              </li>
            }
          </ul>
        </nav>
      }
    </div>
  `,
})
export class ArticleComponent {
  readonly markdown = input.required<string>();
  readonly wiki = input.required<Wiki>();
  readonly page = input.required<Page>();
  readonly pendingUrls = input<ReadonlyMap<string, string>>(new Map());
  readonly wikiRouteOverride = input<string>();
  readonly bundledAssets = input<ReadonlyMap<string, string>>();
  readonly resolveWikiAsset = input<(path: string) => string | undefined>();
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  private readonly wikiRoute = computed(() => this.wikiRouteOverride() ?? `/wiki/${this.wiki().id}`);
  readonly pageRoute = computed(() => `${this.wikiRoute()}/${this.page().id}`);
  private readonly wikiHref = computed(() => this.externalHref(this.wikiRoute()));
  readonly pageHref = computed(() => this.externalHref(this.pageRoute()));
  private readonly rendered = computed(() => renderMarkdown(this.markdown(), {
    wiki: this.wiki(), pagePath: this.page().path, pageTitle: this.page().title,
    pageRoute: this.pageHref(), wikiRoute: this.wikiHref(), pendingUrls: this.pendingUrls(),
    resolveAsset: path => {
      const remote = this.resolveWikiAsset();
      if (remote) return remote(path);
      const bundled = this.bundledAssets();
      return bundled ? bundled.get(path) : assetUrl(this.wiki().id, path);
    },
  }));
  readonly headings = computed(() => this.rendered().headings);
  readonly blocks = computed(() => this.rendered().blocks.map(block => block.kind === 'html'
    // The Markdown renderer returns only DOMPurify-allowlisted HTML, including local preview URLs.
    ? { ...block, html: this.sanitizer.bypassSecurityTrustHtml(block.html) }
    : block));

  follow(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    const copyButton = event.target.closest('button.copy-code');
    if (copyButton) {
      void this.copyCode(copyButton);
      return;
    }
    if (this.openInNewTab(event)) return;
    const href = event.target.closest('a')?.getAttribute('href');
    if (!href?.startsWith(this.wikiHref() + '/')) return;
    event.preventDefault();
    const route = this.wikiRoute() + href.slice(this.wikiHref().length);
    const [path, fragment] = route.split('#');
    if (fragment && path === this.pageRoute()) this.visit(event, fragment);
    else void this.router.navigateByUrl(route);
  }

  private async copyCode(button: Element) {
    const block = button.closest('.code-block');
    const code = block?.querySelector('pre > code');
    const status = block?.querySelector('.copy-status');
    if (!code || !status) return;

    status.textContent = '';
    try {
      await navigator.clipboard.writeText(code.textContent ?? '');
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'Could not copy';
    }
  }

  visit(event: MouseEvent, id: string) {
    if (this.openInNewTab(event)) return;
    event.preventDefault();
    if (scrollToHeading(id)) this.location.replaceState(this.pageRoute() + '#' + id, '', history.state);
  }

  private externalHref(path: string): string {
    return hostedMode ? new URL(this.location.prepareExternalUrl(path), document.baseURI).href : path;
  }

  private openInNewTab(event: MouseEvent): boolean {
    return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  }
}

export function scrollToHeading(id: string): boolean {
  const heading = document.getElementById(id);
  if (!heading || !heading.closest('.markdown')) return false;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
  return true;
}
