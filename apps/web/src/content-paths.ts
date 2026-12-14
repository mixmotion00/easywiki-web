import { contentAssetName, slugSchema } from '@easywiki/contracts';
export { resolveContentPath } from '@easywiki/contracts';

export function assetReference(pagePath: string, assetPath: string): string {
  return '../'.repeat(pagePath.split('/').length - 1) + assetPath;
}

export function assetUrl(wikiId: string, path: string): string | undefined {
  const name = contentAssetName(path);
  if (name && slugSchema.safeParse(wikiId).success) {
    return `/api/wikis/${wikiId}/assets/${name}`;
  }
  return undefined;
}
