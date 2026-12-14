import { z } from 'zod';

export const MAX_MARKDOWN_BYTES = 512 * 1024;
export const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
} as const;

export const slugSchema = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens.');
const titleSchema = z.string().trim().min(1).max(100);
const descriptionSchema = z.string().trim().max(400);
const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const markdownPathSchema = z.string().max(240).regex(
  /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*\.md$/,
  'Use a relative, lowercase Markdown path.',
);
export const assetNameSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,90}\.(?:png|jpe?g|webp|gif|svg)$/);

export function resolveContentPath(pagePath: string, target: string): string | undefined {
  if (!/^(?:[a-z0-9._-]+\/)*[a-z0-9._-]+$/.test(target)) return undefined;
  const path = pagePath.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') {
      if (!path.length) return undefined;
      path.pop();
    } else if (segment !== '.') {
      path.push(segment);
    }
  }
  return path.join('/');
}

export function contentAssetName(path: string): string | undefined {
  const [assets, images, name, extra] = path.split('/');
  if (assets === 'assets' && images === 'images' && extra === undefined && assetNameSchema.safeParse(name).success) return name;
  return undefined;
}

const pageSchema = z.strictObject({ id: slugSchema, title: titleSchema, path: markdownPathSchema });
const chapterSchema = z.strictObject({ id: slugSchema, title: titleSchema, pages: z.array(pageSchema) });
const wikiFields = { id: slugSchema, title: titleSchema, description: descriptionSchema };

export const wikiSchema = z.strictObject({
  schemaVersion: z.literal(1),
  ...wikiFields,
  chapters: z.array(chapterSchema),
}).superRefine((wiki, context) => {
  const chapterIds = new Set<string>();
  const pageIds = new Set<string>();
  const paths = new Set<string>();
  for (const chapter of wiki.chapters) {
    if (chapterIds.has(chapter.id)) context.addIssue({ code: 'custom', message: 'Duplicate chapter ID.' });
    chapterIds.add(chapter.id);
    for (const page of chapter.pages) {
      if (pageIds.has(page.id) || paths.has(page.path)) {
        context.addIssue({ code: 'custom', message: 'Duplicate page ID or Markdown path.' });
      }
      pageIds.add(page.id);
      paths.add(page.path);
    }
  }
});

export const createWikiSchema = z.strictObject(wikiFields);
export const selectProjectSchema = z.strictObject({ mode: z.enum(['create', 'browse']) });
export const createChapterSchema = z.strictObject({ id: slugSchema, title: titleSchema });
export const createPageSchema = createChapterSchema.extend({ chapterId: slugSchema });
export const planPageSaveSchema = z.strictObject({
  markdown: z.string().max(MAX_MARKDOWN_BYTES),
  expectedRevision: revisionSchema,
});
export const savePageSchema = planPageSaveSchema.extend({
  confirmedAssetRemovals: z.array(assetNameSchema).optional(),
});

export type Wiki = z.infer<typeof wikiSchema>;
export type WikiDocument = Wiki & { draftScope?: string };
export type ProjectMode = z.infer<typeof selectProjectSchema>['mode'];
export type ProjectSelection = { id: string } | null;
export type Chapter = z.infer<typeof chapterSchema>;
export type Page = z.infer<typeof pageSchema>;
export type WikiSummary = z.infer<typeof createWikiSchema> & { chapterCount: number; pageCount: number };
export type CreateWiki = z.infer<typeof createWikiSchema>;
export type CreateChapter = z.infer<typeof createChapterSchema>;
export type CreatePage = z.infer<typeof createPageSchema>;
export type SavePage = z.infer<typeof savePageSchema>;
export type PlanPageSave = z.infer<typeof planPageSaveSchema>;
export type PageSavePlan = { removeAssets: string[] };
export type PageDocument = { page: Page; markdown: string; revision: string; retainedAssets?: string[] };
export type HostedRepository = { id: number; name: string };
export type HostedPageDocument = PageDocument & { imageAccess: string };
export type UploadedAsset = { path: string };
export type ApiFailure = { error: { code: string; message: string } };
