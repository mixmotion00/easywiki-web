import {
  Component, DestroyRef, ElementRef, HostListener, Injector, afterNextRender, computed, inject,
  signal, viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { contentAssetName, IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_MARKDOWN_BYTES } from '@easywiki/contracts';
import type { PageDocument, Wiki } from '@easywiki/contracts';
import { WikiApi, apiError } from './api';
import { ArticleComponent, scrollToHeading } from './article';
import { assetReference } from './content-paths';
import { CreateDialogComponent } from './create-dialog';
import type { CreateFields, CreateKind } from './create-dialog';
import { DraftSession } from './drafts';
import { HostedApi, hostedError } from './hosted-api';
import { IconComponent } from './icon';

type Mode = 'Read' | 'Edit' | 'Preview';

@Component({
  selector: 'ew-wiki',
  imports: [ArticleComponent, CreateDialogComponent, IconComponent, RouterLink, RouterLinkActive],
  templateUrl: './wiki.html',
})
export class WikiComponent {
  private readonly api = inject(WikiApi);
  private readonly github = inject(HostedApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly editor = viewChild<ElementRef<HTMLTextAreaElement>>('markdownEditor');
  private loadId = 0;
  private newPageId: string | null = null;

  readonly wikiId = signal('');
  readonly repoId = signal<string | null>(null);
  private readonly imageAccess = signal<string | undefined>(undefined);
  readonly readOnly = computed(() => this.repoId() !== null);
  readonly allWikisLink = computed(() => {
    const repo = this.repoId();
    return repo ? ['/repo', repo] : ['/'];
  });
  readonly articleRoute = computed(() => this.wikiLink(this.wikiId()).join('/'));
  readonly hostedImages = computed(() => {
    const repo = this.repoId();
    const wiki = this.wikiId();
    const access = this.imageAccess();
    if (!repo) return undefined;
    return (path: string) => {
      const name = contentAssetName(path);
      return name && access ? this.github.imageUrl(repo, wiki, name, access) : undefined;
    };
  });
  readonly wiki = signal<Wiki | null>(null);
  readonly document = signal<PageDocument | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly mode = signal<Mode>('Read');
  readonly modes: readonly Mode[] = ['Read', 'Edit', 'Preview'];
  readonly sidebarOpen = signal(false);
  readonly openingFolder = signal(false);
  readonly folderError = signal('');
  readonly createKind = signal<Exclude<CreateKind, 'wiki'> | null>(null);
  readonly working = signal<'saving' | 'refreshing' | null>(null);
  readonly actionError = signal('');
  readonly status = signal('');
  readonly conflict = signal(false);
  readonly draft = new DraftSession();
  readonly savedUrls = new Map<string, string>();

  readonly dirty = computed(() => this.draft.isDirty(this.document()));
  readonly text = computed(() => this.draft.entry()?.markdown ?? this.document()?.markdown ?? '');
  readonly chapter = computed(() => this.wiki()?.chapters.find(chapter =>
    chapter.pages.some(page => page.id === this.document()?.page.id)));
  readonly stale = computed(() => {
    const entry = this.draft.entry();
    return !!entry && entry.revision !== this.document()?.revision;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.loadId++;
      this.draft.release();
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => void this.load());
  }

  async load() {
    const request = ++this.loadId;
    const params = this.route.snapshot.paramMap;
    const repo = params.get('repoId');
    const id = params.get('wikiId') ?? '';
    const pageId = params.get('pageId');
    const info = this.router.currentNavigation()?.extras.info as { editPage?: string } | undefined;
    this.wikiId.set(id);
    this.repoId.set(repo);
    this.imageAccess.set(undefined);
    this.wiki.set(null);
    this.document.set(null);
    this.draft.release();
    this.mode.set('Read');
    this.sidebarOpen.set(false);
    this.folderError.set('');
    this.loading.set(true);
    this.loadError.set('');
    this.actionError.set('');
    this.status.set('');
    this.conflict.set(false);

    try {
      const wiki = await (repo ? this.github.wiki(repo, id) : this.api.wiki(id));
      if (request !== this.loadId) return;
      this.wiki.set(wiki);
      if (!pageId) {
        const first = wiki.chapters.find(chapter => chapter.pages.length)?.pages[0];
        if (first) {
          await this.router.navigate([...this.wikiLink(id), first.id], { replaceUrl: true });
        }
        return;
      }

      if (repo) {
        const doc = await this.github.page(repo, id, pageId);
        if (request !== this.loadId) return;
        this.imageAccess.set(doc.imageAccess);
        this.document.set(doc);
      } else {
        const doc = await this.api.page(id, pageId);
        if (request !== this.loadId) return;
        this.document.set(doc);
        this.draft.recall(wiki.draftScope ?? id, pageId);
        if (info?.editPage === pageId) this.switchMode('Edit');
      }
      const fragment = this.route.snapshot.fragment;
      afterNextRender(() => {
        if (request !== this.loadId) return;
        if (fragment && scrollToHeading(fragment)) return;
        if (info?.editPage !== pageId) {
          globalThis.document.getElementById('page-title')?.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }
      }, { injector: this.injector });
    } catch (error) {
      if (request === this.loadId) this.loadError.set(repo ? hostedError(error) : apiError(error).message);
    } finally {
      if (request === this.loadId) this.loading.set(false);
    }
  }

  wikiLink(id: string): string[] {
    const repo = this.repoId();
    return repo ? ['/repo', repo, 'wiki', id] : ['/wiki', id];
  }

  switchMode(mode: Mode) {
    const doc = this.document();
    if (!doc || this.working() || this.readOnly()) return;
    if (mode === 'Edit') {
      this.draft.start(doc);
      if (this.mode() !== 'Edit') {
        afterNextRender(() => this.editor()?.nativeElement.focus(), { injector: this.injector });
      }
    }
    this.mode.set(mode);
  }

  toggleSidebar() {
    this.sidebarOpen.update(open => !open);
  }

  async openFolder() {
    if (!this.wiki() || this.openingFolder()) return;
    const id = this.wikiId();
    this.openingFolder.set(true);
    this.folderError.set('');
    try {
      await this.api.openFolder(id);
    } catch (error) {
      if (id === this.wikiId()) this.folderError.set(apiError(error).message);
    } finally {
      this.openingFolder.set(false);
    }
  }

  edit(text: string) {
    this.draft.edit(text);
    this.status.set('');
  }

  discard() {
    if (this.working() || (this.dirty() && !window.confirm('Discard this unsaved draft and its pending images?'))) return;
    this.draft.clear();
    this.actionError.set('');
    this.conflict.set(false);
    this.status.set('');
    this.switchMode('Read');
  }

  canLeave(): boolean {
    if (this.working()) return false;
    if (!this.dirty()) return true;
    const text = this.draft.storageWarning()
      ? 'Recent text may be lost because browser storage is unavailable.'
      : 'Your text stays in this browser as a draft.';
    const images = this.draft.activeImages().length ? ' Pending image files will need to be attached again.' : '';
    return window.confirm(`Leave this page with an unsaved draft? ${text}${images}`);
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) {
    if (this.dirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  readonly createContent = async ({ id, title, chapterId }: CreateFields) => {
    if (this.createKind() === 'chapter') {
      this.wiki.set(await this.api.createChapter(this.wikiId(), { id, title }));
    } else {
      const doc = await this.api.createPage(this.wikiId(), { id, title, chapterId });
      this.newPageId = doc.page.id;
    }
  };

  async creationClosed(created: boolean) {
    this.createKind.set(null);
    const pageId = this.newPageId;
    this.newPageId = null;
    if (!created || !pageId) return;
    if (!(await this.router.navigate(['/wiki', this.wikiId(), pageId], { info: { editPage: pageId } }))) {
      try {
        this.wiki.set(await this.api.wiki(this.wikiId()));
        this.status.set('Page created. Open it from the chapter list.');
      } catch (error) {
        this.actionError.set(apiError(error).message);
      }
    }
  }

  pickImages(input: HTMLInputElement) {
    this.attach(Array.from(input.files ?? []));
    input.value = '';
  }

  pasteImages(event: ClipboardEvent) {
    const clipboard = event.clipboardData;
    if (!clipboard?.files.length) return;
    event.preventDefault();
    this.attach(Array.from(clipboard.files));
  }

  dragOver(event: DragEvent) {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  }

  dropImages(event: DragEvent) {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    this.attach(Array.from(event.dataTransfer.files));
  }

  private attach(files: File[]) {
    const doc = this.document();
    if (!doc || this.working() || !files.length) return;
    this.actionError.set('');
    const inserts: string[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const extension = file.name.split('.').at(-1)?.toLowerCase() as keyof typeof IMAGE_TYPES;
      const mediaType = file.type || (Object.hasOwn(IMAGE_TYPES, extension) ? IMAGE_TYPES[extension] : '');
      const filenameExtension = Object.entries(IMAGE_TYPES).find(([, type]) => type === mediaType)?.[0];
      if (!filenameExtension || file.size > MAX_IMAGE_BYTES || !file.size) {
        errors.push(`“${file.name}” must be a PNG, JPEG, WebP or GIF up to 5 MiB.`);
        continue;
      }
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]\\\r\n]/g, '').slice(0, 120) || 'Attached image';
      const reference = assetReference(doc.page.path, `assets/images/pending-${crypto.randomUUID()}.${filenameExtension}`);
      this.draft.stage(reference, file.type ? file : new File([file], file.name, { type: mediaType }));
      inserts.push(`![${alt}](${reference})`);
    }
    this.actionError.set(errors.join(' '));
    if (!inserts.length) return;

    const editor = this.editor()?.nativeElement;
    const current = this.text();
    const start = editor?.selectionStart ?? current.length;
    const end = editor?.selectionEnd ?? start;
    const insertion = (start ? '\n\n' : '') + inserts.join('\n\n') + '\n\n';
    this.edit(current.slice(0, start) + insertion + current.slice(end));
    if (editor) {
      afterNextRender(() => {
        editor.focus();
        editor.setSelectionRange(start + insertion.length, start + insertion.length);
      }, { injector: this.injector });
    }
  }

  async save() {
    const doc = this.document();
    const entry = this.draft.entry();
    if (!doc || !entry || !this.dirty() || this.working() || this.conflict() || this.stale()) return;
    this.actionError.set('');
    this.status.set('');
    if (this.draft.missingImages().length) {
      this.actionError.set('Reattach missing images and remove their original references before saving.');
      return;
    }
    if (new TextEncoder().encode(entry.markdown).length > MAX_MARKDOWN_BYTES) {
      this.actionError.set('Markdown exceeds the 512 KiB limit.');
      return;
    }

    const wikiId = this.wikiId();
    this.working.set('saving');
    try {
      const { removeAssets } = await this.api.planSave(wikiId, doc.page.id, {
        markdown: entry.markdown, expectedRevision: entry.revision,
      });
      if (removeAssets.length && !window.confirm(
        `Save changes and permanently remove ${removeAssets.length === 1 ? 'this image file' : 'these image files'} from the project?\n\n${removeAssets.join('\n')}`,
      )) return;
      for (const item of this.draft.activeImages()) {
        const uploaded = await this.api.upload(wikiId, item.file);
        this.draft.uploaded(item.reference, assetReference(doc.page.path, uploaded.path));
      }
      const saved = await this.api.savePage(wikiId, doc.page.id, {
        markdown: this.text(), expectedRevision: entry.revision,
        confirmedAssetRemovals: removeAssets,
      });
      this.document.set(saved);
      this.draft.clear();
      if (saved.retainedAssets?.length) this.actionError.set(`Page saved. Could not remove these image files: ${saved.retainedAssets.join(', ')}.`);
      else this.status.set('Saved to disk.');
    } catch (error) {
      const failure = apiError(error);
      this.conflict.set(failure.code === 'revision_conflict');
      this.actionError.set(failure.message);
    } finally {
      this.working.set(null);
    }
    if (!this.dirty()) this.switchMode('Read');
  }

  async refreshSaved() {
    const doc = this.document();
    if (!doc || this.working()) return;
    this.working.set('refreshing');
    this.actionError.set('');
    try {
      this.document.set(await this.api.page(this.wikiId(), doc.page.id));
      this.conflict.set(false);
      this.status.set('Latest saved page loaded. Review your draft before saving.');
      this.mode.set('Read');
    } catch (error) {
      this.actionError.set(apiError(error).message);
    } finally {
      this.working.set(null);
    }
  }

  useCurrentRevision() {
    const doc = this.document();
    if (!doc || this.conflict() || this.working()) return;
    this.draft.rebase(doc.revision);
    this.status.set('Draft now uses the current revision.');
  }
}
