import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { MAX_IMAGE_BYTES, MAX_MARKDOWN_BYTES } from '@easywiki/contracts';
import sharp from 'sharp';
import { FilesystemStorage } from '../src/filesystem.js';
import { readLocalPort } from '../src/local-config.js';
import { createServer } from '../src/server.js';
import { seedWorkspace } from './workspace-fixture.js';

const host = 'localhost:4200';
const header = { host };
const origin = { host, origin: 'http://' + host };
const json = { ...origin, 'content-type': 'application/json' };
const wikiInput = { id: 'notes', title: 'Notes', description: 'An independent wiki.' };
const chapterInput = { id: 'basics', title: 'Basics' };
const pageInput = { id: 'intro', title: 'Intro', chapterId: chapterInput.id };
const notes = '/api/wikis/notes';
const intro = notes + '/pages/intro';

test('uses the configured packaged port and requires its exact local HTTP origin', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'easywiki-config-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const path = join(temp, 'easywiki.config.json');
  const config = pathToFileURL(path);
  assert.equal(await readLocalPort(config), 3210);
  await writeFile(path, '\uFEFF{"port":4321}');
  const port = await readLocalPort(config);
  assert.equal(port, 4321);
  const app = createServer(await FilesystemStorage.open(join(temp, 'content')), false, port);
  t.after(() => app.close());
  const request = { method: 'POST' as const, url: '/api/wikis', payload: wikiInput };
  const headers = { ...json, host: '127.0.0.1:4321', origin: 'http://127.0.0.1:4321' };
  assert.equal((await app.inject({ ...request, headers: { ...headers, origin: 'http://127.0.0.1:3210' } })).statusCode, 403);
  assert.equal((await app.inject({ ...request, headers: { ...headers, host: 'external.example' } })).statusCode, 403);
  assert.equal((await app.inject({ ...request, headers })).statusCode, 201);
  for (const invalid of ['{', '{}', '{"port":"4321"}', '{"port":0}', '{"port":65536}', '{"port":3.5}', '{"port":4321,"host":"0.0.0.0"}']) {
    await writeFile(path, invalid);
    await assert.rejects(readLocalPort(config), /easywiki\.config\.json/);
  }
});

async function fixture(t: { after: (fn: () => Promise<void>) => void }, picker?: () => Promise<string | null>) {
  const temp = await mkdtemp(join(tmpdir(), 'easywiki-api-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'content');
  seedWorkspace(root, new URL('../../../content/easywiki-guide/', import.meta.url));
  const app = createServer(await FilesystemStorage.open(root), false, undefined, picker);
  t.after(() => app.close());
  return { app, root, temp };
}

test('opens and creates projects in selected folders without accepting paths from the browser', async t => {
  let selection: string | null = null;
  let picks = 0;
  const { app, root, temp } = await fixture(t, async () => { picks++; return selection; });
  const request = (payload: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/api/projects/select', headers: json, payload });
  assert.equal((await request({ mode: 'browse', path: temp })).statusCode, 400);
  assert.equal(picks, 0);
  assert.equal((await request({ mode: 'browse' })).statusCode, 204);

  selection = join(temp, 'My Tutorial');
  await mkdir(selection);
  await writeFile(join(selection, '.keep'), 'existing');
  assert.equal((await request({ mode: 'create' })).json().error.code, 'folder_not_empty');
  assert.equal(await readFile(join(selection, '.keep'), 'utf8'), 'existing');
  assert.equal((await request({ mode: 'browse' })).statusCode, 404);
  await rm(join(selection, '.keep'));
  await writeFile(join(selection, 'wiki.json'), '{"schemaVersion":2}');
  assert.equal((await request({ mode: 'browse' })).statusCode, 422);
  await rm(join(selection, 'wiki.json'));

  const created = await request({ mode: 'create' });
  assert.equal(created.statusCode, 201);
  const id = created.json().id as string;
  const uri = '/api/wikis/' + id;
  const manifest = JSON.parse(await readFile(join(selection, 'wiki.json'), 'utf8'));
  assert.deepEqual(manifest, { schemaVersion: 1, id, title: 'My Tutorial', description: '', chapters: [] });
  assert.equal((await app.inject({ url: uri, headers: header })).json().draftScope.length, 64);
  assert.equal((await app.inject({ method: 'POST', url: uri + '/chapters', headers: json, payload: chapterInput })).statusCode, 201);
  assert.equal((await app.inject({ method: 'POST', url: uri + '/pages', headers: json, payload: pageInput })).statusCode, 201);
  assert.equal(await readFile(join(selection, 'chapters/basics/intro.md'), 'utf8'), '');

  const copied = join(temp, 'Renamed Folder');
  await cp(selection, copied, { recursive: true });
  selection = copied;
  assert.equal((await request({ mode: 'browse' })).statusCode, 409);
  const openedFolders: string[] = [];
  const reopened = createServer(await FilesystemStorage.open(root), false, undefined, async () => copied,
    async folder => { openedFolders.push(folder); });
  t.after(() => reopened.close());
  const opened = await reopened.inject({ method: 'POST', url: '/api/projects/select', headers: json, payload: { mode: 'browse' } });
  assert.equal(opened.statusCode, 200);
  assert.deepEqual(opened.json(), { id });
  assert.equal((await reopened.inject({ url: uri + '/pages/intro', headers: header })).statusCode, 200);
  const reveal = { method: 'POST' as const, url: uri + '/open-folder', payload: {} };
  assert.equal((await reopened.inject({ ...reveal, headers: header })).statusCode, 403);
  assert.equal((await reopened.inject({ ...reveal, headers: json })).statusCode, 204);
  assert.deepEqual(openedFolders, [await realpath(copied)]);
});

async function createNotes(app: Awaited<ReturnType<typeof fixture>>['app']) {
  assert.equal((await app.inject({ method: 'POST', url: '/api/wikis', headers: json, payload: wikiInput })).statusCode, 201);
  assert.equal((await app.inject({ method: 'POST', url: notes + '/chapters', headers: json, payload: chapterInput })).statusCode, 201);
  const response = await app.inject({ method: 'POST', url: notes + '/pages', headers: json, payload: pageInput });
  assert.equal(response.statusCode, 201);
  return response.json().revision as string;
}

function multipart(data: Buffer, mimetype = 'image/png', field = 'image') {
  const boundary = 'easywiki-test-boundary';
  return {
    headers: { ...origin, 'content-type': 'multipart/form-data; boundary=' + boundary },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="upload"\r\nContent-Type: ${mimetype}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

test('requires confirmation of removed images and keeps assets that still have references', async t => {
  const { app, root } = await fixture(t);
  await createNotes(app);
  const second = { ...pageInput, id: 'second' };
  assert.equal((await app.inject({ method: 'POST', url: notes + '/pages', headers: json, payload: second })).statusCode, 201);

  const directory = join(root, 'notes/assets/images');
  const chapter = join(root, 'notes/chapters/basics');
  await mkdir(directory, { recursive: true });
  for (const name of ['removed.png', 'shared.png', 'kept.png', 'example.png']) {
    await writeFile(join(directory, name), 'fixture');
  }
  const before = [
    '![removed](../../assets/images/removed.png)', '![shared](../../assets/images/shared.png)',
    '![kept](../../assets/images/kept.png)', '```md', '![example](../../assets/images/example.png)', '```',
  ].join('\n\n');
  await writeFile(join(chapter, 'intro.md'), before);
  await writeFile(join(chapter, 'second.md'), '![shared][image]\n\n[image]: ../../assets/images/shared.png');
  const { revision } = (await app.inject({ url: intro, headers: header })).json();
  const payload = { markdown: '![kept](../../assets/images/kept.png)', expectedRevision: revision };
  const plan = await app.inject({ method: 'POST', url: intro + '/save-plan', headers: json, payload });
  assert.deepEqual(plan.json(), { removeAssets: ['removed.png'] });
  const save = (confirmedAssetRemovals?: string[]) => app.inject({
    method: 'PUT', url: intro, headers: json, payload: { ...payload, confirmedAssetRemovals },
  });
  assert.equal((await save()).json().error.code, 'image_removal_confirmation');
  assert.equal(await readFile(join(chapter, 'intro.md'), 'utf8'), before);
  assert.equal(await readFile(join(directory, 'removed.png'), 'utf8'), 'fixture');

  assert.equal((await save(['removed.png', 'shared.png', 'kept.png', 'example.png'])).statusCode, 200);
  await assert.rejects(readFile(join(directory, 'removed.png')), { code: 'ENOENT' });
  for (const name of ['shared.png', 'kept.png', 'example.png']) {
    assert.equal(await readFile(join(directory, name), 'utf8'), 'fixture');
  }
  assert.equal(await readFile(join(chapter, 'intro.md'), 'utf8'), payload.markdown);
});

test('discovers valid seed manifests and ignores unrelated or invalid directories', async t => {
  const { app, root } = await fixture(t);
  await mkdir(join(root, 'invalid'));
  await writeFile(join(root, 'invalid/wiki.json'), '{"schemaVersion":2}');
  await mkdir(join(root, 'unrelated'));
  const response = await app.inject({ url: '/api/wikis', headers: header });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().map(({ id, chapterCount, pageCount }: Record<string, unknown>) =>
    [id, chapterCount, pageCount]), [['easywiki-guide', 1, 2], ['kubernetes', 2, 3], ['reverse-engineering', 2, 3]]);
  assert.equal((await app.inject({ url: '/api/wikis/invalid', headers: header })).statusCode, 422);
});

test('creates independent wikis and pages, updates revisions and persists across API restart', async t => {
  const { app, root } = await fixture(t);
  const revision = await createNotes(app);
  const markdown = '# My notes\n\nSaved locally.';
  const updated = await app.inject({ method: 'PUT', url: intro, headers: json, payload: { markdown, expectedRevision: revision } });
  assert.equal(updated.statusCode, 200);
  assert.notEqual(updated.json().revision, revision);
  assert.equal(await readFile(join(root, 'notes/chapters/basics/intro.md'), 'utf8'), markdown);
  await app.close();
  const reopened = createServer(await FilesystemStorage.open(root));
  t.after(() => reopened.close());
  assert.deepEqual((await reopened.inject({ url: intro, headers: header })).json(), updated.json());
  assert.equal((await reopened.inject({ url: '/api/wikis/kubernetes/pages/intro', headers: header })).statusCode, 404);
  assert.equal((await reopened.inject({ url: '/api/wikis', headers: header })).json().length, 4);
});

test('serializes writes, rejects stale revisions and preserves files on duplicate creation', async t => {
  const { app, root } = await fixture(t);
  const revision = await createNotes(app);
  const writes = await Promise.all(['Option A', 'Option B'].map(markdown => app.inject({
    method: 'PUT', url: intro, headers: json, payload: { markdown, expectedRevision: revision },
  })));
  assert.deepEqual(writes.map(write => write.statusCode).sort(), [200, 409]);
  const conflict = writes.find(write => write.statusCode === 409)!;
  assert.equal(conflict.json().error.code, 'revision_conflict');
  const current = writes.find(write => write.statusCode === 200)!.json();
  for (const [url, payload] of [['/api/wikis', wikiInput], [notes + '/chapters', chapterInput], [notes + '/pages', pageInput]] as const) {
    assert.equal((await app.inject({ method: 'POST', url, headers: json, payload })).statusCode, 409);
  }
  const unlisted = join(root, 'notes/chapters/basics/existing.md');
  await writeFile(unlisted, 'handwritten file');
  assert.equal((await app.inject({ method: 'POST', url: notes + '/pages', headers: json, payload: { ...pageInput, id: 'existing' } })).statusCode, 409);
  assert.equal(await readFile(unlisted, 'utf8'), 'handwritten file');
  assert.equal((await app.inject({ url: intro, headers: header })).json().markdown, current.markdown);
  await writeFile(join(root, 'notes/chapters/basics/intro.md'), '# External change');
  assert.equal((await app.inject({ method: 'PUT', url: intro, headers: json, payload: { markdown: 'new', expectedRevision: current.revision } })).json().error.code, 'revision_conflict');
  assert.equal((await app.inject({ method: 'PUT', url: intro, headers: json, payload: { markdown: 'é'.repeat(MAX_MARKDOWN_BYTES / 2 + 1), expectedRevision: current.revision } })).statusCode, 413);
});

test('rejects unexpected hosts, cross-origin requests, content types and invalid payloads', async t => {
  const { app } = await fixture(t);
  assert.equal((await app.inject({ url: '/api/wikis', headers: { host: 'other.test:4200' } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/wikis', headers: { host, origin: 'http://other.test' } })).statusCode, 403);
  for (const headers of [header, { ...json, origin: 'http://127.0.0.1:4200' }, { ...json, 'sec-fetch-site': 'same-site' }]) {
    assert.equal((await app.inject({ method: 'POST', url: '/api/wikis', headers, payload: wikiInput })).statusCode, 403);
  }
  assert.equal((await app.inject({ method: 'POST', url: '/api/wikis', headers: { ...origin, 'content-type': 'text/plain' }, payload: 'text' })).statusCode, 415);
  assert.equal((await app.inject({ method: 'POST', url: '/api/wikis', headers: json, payload: { ...wikiInput, id: '../notes' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/wikis', headers: json, payload: { ...wikiInput, path: '/tmp' } })).statusCode, 400);
});

test('blocks encoded traversal, malformed manifests and symlinks on read and write', async t => {
  const { app, root, temp } = await fixture(t);
  const wiki = await app.inject({ url: '/api/wikis/kubernetes', headers: header });
  const manifest = wiki.json();
  await symlink(join(root, 'kubernetes'), join(root, 'alias'));
  assert.equal((await app.inject({ url: '/api/wikis/alias', headers: header })).statusCode, 403);
  const seed = '/api/wikis/kubernetes/pages/pods';
  const revision = (await app.inject({ url: seed, headers: header })).json().revision;
  const outside = join(temp, 'outside.md');
  await writeFile(outside, 'outside');
  const pods = join(root, 'kubernetes/chapters/workloads/pods.md');
  await rm(pods);
  await symlink(outside, pods);
  assert.equal((await app.inject({ url: seed, headers: header })).statusCode, 403);
  assert.equal((await app.inject({ method: 'PUT', url: seed, headers: json, payload: { markdown: 'wrong', expectedRevision: revision } })).statusCode, 403);
  assert.equal(await readFile(outside, 'utf8'), 'outside');
  const redirect = join(root, 'kubernetes/chapters/linked');
  await symlink(temp, redirect);
  assert.equal((await app.inject({ method: 'POST', url: '/api/wikis/kubernetes/chapters', headers: json, payload: { id: 'linked', title: 'Linked' } })).statusCode, 201);
  assert.equal((await app.inject({ method: 'POST', url: '/api/wikis/kubernetes/pages', headers: json, payload: { ...pageInput, chapterId: 'linked' } })).statusCode, 403);
  for (const path of ['%2e%2e', '..%2F..%2Freverse-engineering%2Fwiki.json', '%252E%252E%252Fsecret.png', '%5C..%5Csecret.png']) {
    assert.ok([400, 403, 404].includes((await app.inject({ url: '/api/wikis/kubernetes/assets/' + path, headers: header })).statusCode));
  }
  manifest.chapters[0].pages[0].path = '../outside.md';
  await writeFile(join(root, 'kubernetes/wiki.json'), JSON.stringify(manifest));
  assert.equal((await app.inject({ url: seed, headers: header })).statusCode, 422);
});

test('accepts and serves bounded raster images with wiki scope, and rejects invalid uploads', async t => {
  const { app, root } = await fixture(t);
  const image = sharp({ create: { width: 2, height: 2, channels: 3, background: '#2f8977' } });
  const assets = '/api/wikis/kubernetes/assets';
  for (const [format, type] of [['png', 'image/png'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp'], ['gif', 'image/gif']] as const) {
    const bytes = await image.clone().toFormat(format).toBuffer();
    const upload = await app.inject({ method: 'POST', url: assets, ...multipart(bytes, type) });
    assert.equal(upload.statusCode, 201, upload.body);
    const name = upload.json().path.split('/').at(-1);
    const download = await app.inject({ url: assets + '/' + name, headers: header });
    assert.equal(download.statusCode, 200);
    assert.equal(download.headers['content-type'], type);
    assert.equal(download.headers['x-content-type-options'], 'nosniff');
    assert.deepEqual(download.rawPayload, bytes);
    assert.deepEqual(await readFile(join(root, 'kubernetes/assets/images', name)), bytes);
    assert.equal((await app.inject({ url: '/api/wikis/reverse-engineering/assets/' + name, headers: header })).statusCode, 404);
  }
  const svg = await app.inject({ url: assets + '/pod-layout.svg', headers: header });
  assert.equal(svg.headers['content-type'], 'image/svg+xml');
  assert.match(String(svg.headers['content-security-policy']), /sandbox/);
  const png = await image.clone().png().toBuffer();
  const wide = await sharp({ create: { width: 8193, height: 1, channels: 3, background: '#fff' } }).png().toBuffer();
  for (const [body, status] of [
    [multipart(Buffer.from('<svg/>'), 'image/svg+xml'), 415],
    [multipart(png, 'image/jpeg'), 415],
    [multipart(png.subarray(0, 36)), 415],
    [multipart(png, 'image/png', 'unexpected'), 400],
    [multipart(wide), 413],
    [multipart(Buffer.alloc(MAX_IMAGE_BYTES + 1)), 413],
  ] as const) {
    assert.equal((await app.inject({ method: 'POST', url: assets, ...body })).statusCode, status);
  }
  const valid = multipart(png);
  assert.equal((await app.inject({ method: 'POST', url: assets, ...valid, headers: { ...valid.headers, origin: 'http://other.test' } })).statusCode, 403);
});
