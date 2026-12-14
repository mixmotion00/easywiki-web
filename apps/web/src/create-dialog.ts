import { Component, ElementRef, afterNextRender, computed, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { createChapterSchema, createPageSchema, createWikiSchema } from '@easywiki/contracts';
import type { Chapter } from '@easywiki/contracts';
import { apiError } from './api';
import { IconComponent } from './icon';
import { toSlug } from './slug';

export type CreateKind = 'wiki' | 'chapter' | 'page';
export type CreateFields = { id: string; title: string; description: string; chapterId: string };

@Component({
  selector: 'ew-create-dialog',
  imports: [FormsModule, IconComponent],
  template: `
    <dialog #dialog aria-labelledby="create-title" (cancel)="cancel($event)">
      <form class="create-form" (ngSubmit)="submit()">
        <div class="dialog-heading">
          <h2 id="create-title">{{ heading() }}</h2>
          <button type="button" class="button icon-button" aria-label="Close dialog" (click)="close()" [disabled]="busy()">
            <ew-icon name="close"/>
          </button>
        </div>
        @if (kind() === 'page') {
          <label for="new-chapter">Chapter</label>
          <select id="new-chapter" name="chapter" [ngModel]="chapterId() || chapters().at(0)?.id" (ngModelChange)="chapterId.set($event)" [disabled]="busy()">
            @for (chapter of chapters(); track chapter.id) {
              <option [value]="chapter.id">{{ chapter.title }}</option>
            }
          </select>
        }
        <label for="new-title">Title</label>
        <input id="new-title" name="title" #titleField [ngModel]="title()" (ngModelChange)="changeTitle($event)" [disabled]="busy()" required maxlength="100">
        <label for="new-slug">Slug</label>
        <input id="new-slug" name="slug" [ngModel]="slug()" (ngModelChange)="changeSlug($event)" [disabled]="busy()" required maxlength="64" autocomplete="off" spellcheck="false" aria-describedby="slug-hint">
        <p class="field-hint" id="slug-hint">Used in the URL. Use lowercase letters, digits and hyphens.</p>
        @if (kind() === 'wiki') {
          <label for="new-description">Description <span class="field-hint">(optional)</span></label>
          <textarea id="new-description" name="description" [ngModel]="description()" (ngModelChange)="description.set($event)" [disabled]="busy()" maxlength="400" rows="3"></textarea>
        }
        @if (error()) { <p class="notice error" role="alert">{{ error() }}</p> }
        <div class="dialog-actions">
          <button type="button" class="button" (click)="close()" [disabled]="busy()">Cancel</button>
          <button type="submit" class="button primary" [disabled]="busy()">{{ busy() ? 'Creating…' : heading() }}</button>
        </div>
      </form>
    </dialog>
  `,
})
export class CreateDialogComponent {
  readonly kind = input.required<CreateKind>();
  readonly chapters = input<Chapter[]>([]);
  readonly action = input.required<(fields: CreateFields) => Promise<void>>();
  readonly closed = output<boolean>();

  readonly heading = computed(() => `Create ${this.kind()}`);
  readonly title = signal('');
  readonly slug = signal('');
  readonly description = signal('');
  readonly chapterId = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  private editedSlug = false;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly titleField = viewChild.required<ElementRef<HTMLInputElement>>('titleField');

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      this.titleField().nativeElement.focus();
    });
  }

  changeTitle(value: string) {
    this.title.set(value);
    if (!this.editedSlug) this.slug.set(toSlug(value));
  }

  changeSlug(value: string) {
    this.editedSlug = true;
    this.slug.set(value);
  }

  cancel(event: Event) {
    event.preventDefault();
    this.close();
  }

  close(created = false) {
    if (this.busy()) return;
    this.dialog().nativeElement.close();
    this.closed.emit(created);
  }

  async submit() {
    if (this.busy()) return;
    const fields = {
      id: this.slug().trim(),
      title: this.title().trim(),
      description: this.description().trim(),
      chapterId: this.chapterId() || this.chapters()[0]?.id || '',
    };
    const base = { id: fields.id, title: fields.title };
    const result = this.kind() === 'wiki'
      ? createWikiSchema.safeParse({ ...base, description: fields.description })
      : this.kind() === 'chapter'
        ? createChapterSchema.safeParse(base)
        : createPageSchema.safeParse({ ...base, chapterId: fields.chapterId });
    if (!result.success) {
      this.error.set(result.error.issues[0]?.message ?? 'Check the form and try again.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.action()(fields);
      this.busy.set(false);
      this.close(true);
    } catch (error) {
      this.error.set(apiError(error).message);
      this.busy.set(false);
    }
  }
}
