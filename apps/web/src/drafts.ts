import { computed, signal } from '@angular/core';
import type { PageDocument } from '@easywiki/contracts';
import { z } from 'zod';

const pendingSchema = z.object({ reference: z.string().max(300), name: z.string().max(250) });
const draftSchema = z.object({
  version: z.literal(1),
  markdown: z.string(),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  pending: z.array(pendingSchema),
});

type PendingImage = z.infer<typeof pendingSchema>;
type LocalImage = PendingImage & { file: File; url: string };

export class DraftSession {
  readonly entry = signal<z.infer<typeof draftSchema> | null>(null);
  readonly storageWarning = signal('');
  private readonly images = signal<LocalImage[]>([]);
  private key = '';

  readonly pendingUrls = computed(() => new Map(this.images().map(image => [image.reference, image.url])));
  readonly activeImages = computed(() => this.images().filter(image => this.entry()?.markdown.includes(image.reference)));
  readonly missingImages = computed(() => {
    const entry = this.entry();
    const urls = this.pendingUrls();
    return entry?.pending.filter(image => entry.markdown.includes(image.reference) && !urls.has(image.reference)) ?? [];
  });

  recall(wikiId: string, pageId: string) {
    this.release();
    this.key = `easywiki:draft:${wikiId}:${pageId}`;
    try {
      const stored = localStorage.getItem(this.key);
      if (!stored) return;
      const parsed = draftSchema.safeParse(JSON.parse(stored));
      if (parsed.success) this.entry.set(parsed.data);
      else this.storageWarning.set('The existing browser draft could not be read.');
    } catch {
      this.storageWarning.set('The existing browser draft could not be read.');
    }
  }

  release() {
    for (const image of this.images()) URL.revokeObjectURL(image.url);
    this.images.set([]);
    this.entry.set(null);
    this.storageWarning.set('');
    this.key = '';
  }

  start(page: PageDocument) {
    if (!this.entry()) this.entry.set({ version: 1, markdown: page.markdown, revision: page.revision, pending: [] });
  }

  isDirty(page: PageDocument | null): boolean {
    const entry = this.entry();
    return !!entry && !!page && (entry.markdown !== page.markdown || entry.revision !== page.revision);
  }

  edit(markdown: string) {
    this.entry.update(entry => entry && { ...entry, markdown });
    this.remember();
  }

  stage(reference: string, file: File) {
    const name = file.name.slice(0, 250);
    const url = URL.createObjectURL(file);
    this.images.update(images => [...images, { file, url, reference, name }]);
    this.entry.update(entry => entry && { ...entry, pending: [...entry.pending, { reference, name }] });
  }

  uploaded(reference: string, replacement: string) {
    const image = this.images().find(item => item.reference === reference);
    if (image) URL.revokeObjectURL(image.url);
    this.images.update(items => items.filter(item => item.reference !== reference));
    this.entry.update(entry => entry && {
      ...entry,
      markdown: entry.markdown.replaceAll(reference, replacement),
      pending: entry.pending.filter(item => item.reference !== reference),
    });
    this.remember();
  }

  rebase(revision: string) {
    this.entry.update(entry => entry && { ...entry, revision });
    this.remember();
  }

  clear() {
    const key = this.key;
    this.release();
    this.key = key;
    try {
      localStorage.removeItem(key);
    } catch {
      this.storageWarning.set('The saved browser draft could not be removed.');
    }
  }

  private remember() {
    const entry = this.entry();
    if (!this.key || !entry) return;
    try {
      localStorage.setItem(this.key, JSON.stringify(entry));
      this.storageWarning.set('');
    } catch {
      this.storageWarning.set('Browser storage is unavailable or full. Recent edits may be lost on reload.');
    }
  }
}
