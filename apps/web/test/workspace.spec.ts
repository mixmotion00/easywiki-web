import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import sharp from 'sharp';

const root = process.env['EASYWIKI_BROWSER_ROOT']!;
const editor = (page: Page) => page.getByRole('textbox', { name: 'Markdown', exact: true });
const preview = (page: Page) => page.getByRole('button', { name: 'Preview', exact: true });
const read = (page: Page) => page.getByRole('button', { name: 'Read', exact: true });
const edit = (page: Page) => page.getByRole('button', { name: 'Edit', exact: true });

function imageBytes() {
  return sharp({ create: { width: 6, height: 6, channels: 3, background: '#448177' } }).png().toBuffer();
}

async function create(page: Page, kind: string, title: string, description?: string) {
  const dialog = page.getByRole('dialog', { name: 'Create ' + kind });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Title').fill(title);
  if (description) await dialog.getByLabel('Description').fill(description);
  await dialog.getByRole('button', { name: 'Create ' + kind, exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function expectDecoded(page: Page, alt: string) {
  const image = page.getByRole('img', { name: alt });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  return image;
}

test('browses seeded wikis, moves between pages and preserves the chosen theme', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your knowledge workspace' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Kubernetes & Microservices/ })).toContainText('3 pages');
  await expect(page.getByRole('link', { name: /Reverse Engineering Fundamentals/ })).toContainText('2 chapters');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: /Kubernetes & Microservices/ }).click();
  await expect(page).toHaveURL(/\/wiki\/kubernetes\/pods$/);
  await expect(page.getByRole('heading', { name: 'Pods', exact: true })).toBeVisible();
  await expect(page.locator('.visual-callout')).toContainText('Key concept');
  await expectDecoded(page, 'One pod encloses two containers that share a network and a volume.');
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'A short example' }).click();
  await expect(page).toHaveURL(/#section-a-short-example$/);
  await page.getByRole('navigation', { name: 'Wiki chapters' }).getByRole('link', { name: 'Deployments' }).click();
  await expect(page.getByRole('heading', { name: 'Deployments', exact: true })).toBeVisible();
  await expect(page.locator('pre code.hljs').filter({ hasText: 'kubectl rollout status' })).toBeVisible();
  await page.getByRole('link', { name: 'All wikis', exact: true }).click();
  await page.getByRole('link', { name: /Reverse Engineering Fundamentals/ }).click();
  await expect(page).toHaveURL(/\/wiki\/reverse-engineering\/registers$/);
  await expect(page.getByRole('navigation', { name: 'Wiki chapters' })).not.toContainText('Deployments');
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Chapters' }).click();
  await page.getByRole('navigation', { name: 'Wiki chapters' }).getByRole('link', { name: 'Stack Memory' }).click();
  await expect(page.getByRole('heading', { name: 'Stack Memory', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Wiki chapters' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('creates a wiki and page, previews plugins and images, then persists them to disk', async ({ page, browser }) => {
  await page.goto('/');
  // Replace the operating-system chooser while keeping the real wiki editor and API.
  await page.route('**/api/projects/select', async route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'create' });
    const response = await route.fetch({
      url: new URL('/api/wikis', route.request().url()).href,
      postData: { id: 'test-notebook', title: 'Test Notebook', description: 'An isolated browser fixture.' },
    });
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Create Wiki Project', exact: true }).click();
  await page.getByRole('button', { name: 'Create a chapter' }).click();
  await create(page, 'chapter', 'First Chapter');
  await page.getByRole('button', { name: 'Create a page' }).click();
  await create(page, 'page', 'First Page');
  await expect(page).toHaveURL(/\/wiki\/test-notebook\/first-page$/);
  await expect(editor(page)).toBeFocused();

  let attemptedExternalImage = false;
  await page.route('https://example.invalid/**', async route => {
    attemptedExternalImage = true;
    await route.abort();
  });
  const markdown = [
    '# First Page', '', '## Local draft', '', 'Text across browser sessions.', '',
    '![remote](https://example.invalid/asset.png)', '', '[unsafe](javascript:void(0))', '',
    '<script>window.markdownScriptRan = true;</script>', '',
    '<img src="https://example.invalid/raw.png" alt="should be inert">', '',
    '```visual', '{"type":"callout","version":1,"data":{"title":"A callout","text":"Rendered by a registered component."}}', '```', '',
    '```visual', '{"type":"missing","version":1,"data":{}}', '```', '',
    '```visual', '{"type":"callout","version":2,"data":{}}', '```', '',
    '```visual', '{"type":"callout","version":1,"data":{}}', '```', '',
    '```visual', '{ invalid', '```', '',
    '```typescript', 'const number = 7;', '```',
  ].join('\n');
  await editor(page).fill(markdown);
  await editor(page).press('Control+End');
  await editor(page).evaluate(node => {
    const field = node as HTMLTextAreaElement;
    field.setSelectionRange(field.value.length, field.value.length);
  });
  const bytes = await imageBytes();
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: bytes });
  await expect(editor(page)).toHaveValue(/!\[sample\]\(\.\.\/\.\.\/assets\/images\/pending-/);
  await editor(page).evaluate((node, data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'clipboard.png', { type: 'image/png' }));
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, [...bytes]);
  await expect(editor(page)).toHaveValue(/!\[clipboard\]\(/);

  await read(page).click();
  await expect(page.getByRole('heading', { name: 'Local draft' })).toHaveCount(0);
  await preview(page).click();
  await expect(page.locator('.visual-callout')).toContainText('A callout');
  await expect(page.getByText('Unknown visual plugin “missing”.')).toBeVisible();
  await expect(page.getByText('Visual plugin “callout” does not support version 2.')).toBeVisible();
  await expect(page.getByText('Visual plugin “callout” has invalid configuration.')).toBeVisible();
  await expect(page.getByText('Visual block has invalid JSON.')).toBeVisible();
  await expect(page.locator('.markdown script')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'unsafe' })).toHaveCount(0);
  await expect(page.getByText('Image unavailable: remote')).toBeVisible();
  const previewImage = await expectDecoded(page, 'sample');
  await expect(previewImage).toHaveAttribute('src', /^blob:/);
  await expectDecoded(page, 'clipboard');
  expect(attemptedExternalImage).toBe(false);
  expect(await page.evaluate(() => Object.hasOwn(window, 'markdownScriptRan'))).toBe(false);

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved to disk.')).toBeVisible();
  await expect(read(page)).toHaveAttribute('aria-pressed', 'true');
  const saved = await expectDecoded(page, 'sample');
  await expect(saved).toHaveAttribute('src', /^\/api\/wikis\/test-notebook\/assets\//);
  const imagePath = (await saved.getAttribute('src'))!.split('/').at(-1)!;
  const file = await readFile(join(root, 'test-notebook/chapters/first-chapter/first-page.md'), 'utf8');
  expect(file).toContain('Text across browser sessions.');
  expect(file).not.toContain('assets/images/pending-');
  expect(await readFile(join(root, 'test-notebook/assets/images', imagePath))).toEqual(bytes);

  const readMarkup = await page.locator('.markdown').innerHTML();
  await preview(page).click();
  expect(await page.locator('.markdown').innerHTML()).toBe(readMarkup);
  const fresh = await browser.newPage();
  try {
    await fresh.goto(page.url());
    await expect(fresh.getByText('Text across browser sessions.')).toBeVisible();
    await expectDecoded(fresh, 'clipboard');
  } finally {
    await fresh.close();
  }

  await page.route('**/api/wikis/test-notebook/open-folder', async route => {
    expect(route.request().method()).toBe('POST');
    await route.fulfill({ status: 204 });
  });
  const revealed = page.waitForResponse(response => response.url().endsWith('/open-folder'));
  await page.getByRole('button', { name: 'Open Project Folder' }).click();
  expect((await revealed).status()).toBe(204);

  await edit(page).click();
  const withoutSample = (await editor(page).inputValue()).replace(/!\[sample\]\([^)]+\)/, '');
  await editor(page).fill(withoutSample);
  const save = page.getByRole('button', { name: 'Save changes' });
  await Promise.all([
    page.waitForEvent('dialog').then(async dialog => {
      expect(dialog.message()).toContain(imagePath);
      await dialog.dismiss();
    }),
    save.click(),
  ]);
  await expect(save).toBeEnabled();
  expect(await readFile(join(root, 'test-notebook/assets/images', imagePath))).toEqual(bytes);

  await Promise.all([page.waitForEvent('dialog').then(dialog => dialog.accept()), save.click()]);
  await expect(page.getByText('Saved to disk.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'sample' })).toHaveCount(0);
  await expect(readFile(join(root, 'test-notebook/assets/images', imagePath))).rejects.toMatchObject({ code: 'ENOENT' });
  await expectDecoded(page, 'clipboard');
});

test('browses a project folder and shows chooser errors on the startup screen', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/projects/select', async route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'browse' });
    if (++attempts === 1) {
      await route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'Project manifest (wiki.json) was not found.' } } });
    } else {
      await route.fulfill({ json: { id: 'easywiki-guide' } });
    }
  });
  await page.goto('/');
  const browse = page.getByRole('button', { name: 'Browse Project' });
  await browse.click();
  await expect(page.getByRole('alert')).toContainText('wiki.json');
  await browse.click();
  await expect(page).toHaveURL(/\/wiki\/easywiki-guide\/how-to-use-easywiki$/);
});

test('opens the bundled Markdown guide in a new tab and stays in the current draft', async ({ page, context }) => {
  await page.goto('/wiki/kubernetes/pods');
  await edit(page).click();
  await editor(page).fill('My current draft');
  const [guide] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Markdown Guide (opens in a new tab)' }).click(),
  ]);
  await expect(guide.getByRole('heading', { name: 'How to use EasyWiki', exact: true })).toBeVisible();
  await expectDecoded(guide, 'The note and its image live in separate folders inside the same wiki.');
  await guide.getByRole('button', { name: 'Markdown source' }).click();
  await expect(guide.locator('.guide-source')).toContainText('**bold text**');
  await guide.getByRole('button', { name: 'Rendered' }).click();
  await guide.locator('.markdown').getByRole('link', { name: 'Markdown practice', exact: true }).click();
  await expect(guide).toHaveURL(/\/guide\/markdown-practice$/);
  await expect(guide.getByRole('heading', { name: 'Markdown practice', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/wiki\/kubernetes\/pods$/);
  await expect(editor(page)).toHaveValue('My current draft');
  await guide.close();
});

test('switches projects from the reader and preserves the current draft', async ({ page }) => {
  await page.route('**/api/projects/select', async route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'browse' });
    await route.fulfill({ json: { id: 'easywiki-guide' } });
  });
  await page.goto('/wiki/kubernetes/pods');
  await edit(page).click();
  await editor(page).fill('Draft before switching projects');
  const browse = page.getByRole('banner').getByRole('button', { name: 'Browse Project' });

  await Promise.all([page.waitForEvent('dialog').then(dialog => dialog.dismiss()), browse.click()]);
  await expect(browse).toBeEnabled();
  await expect(page).toHaveURL(/\/wiki\/kubernetes\/pods$/);
  await expect(editor(page)).toHaveValue('Draft before switching projects');

  await Promise.all([page.waitForEvent('dialog').then(dialog => dialog.accept()), browse.click()]);
  await expect(page).toHaveURL(/\/wiki\/easywiki-guide\/how-to-use-easywiki$/);
  await expect(browse).toBeVisible();
  await page.goto('/wiki/kubernetes/pods');
  await edit(page).click();
  await expect(editor(page)).toHaveValue('Draft before switching projects');
});

test('keeps text drafts through navigation and reload, and flags missing image files', async ({ page }) => {
  await page.goto('/wiki/kubernetes/pods');
  await edit(page).click();
  await editor(page).fill('## Retained draft\n\nThis text should survive.');
  await page.locator('input[type=file]').setInputFiles({ name: 'unsaved.png', mimeType: 'image/png', buffer: await imageBytes() });
  await expect(editor(page)).toHaveValue(/pending-/);
  await expect(page.getByText('Pending image files are kept until you leave this page.')).toBeVisible();
  const internalDialogs: string[] = [];
  page.on('dialog', async dialog => {
    if (dialog.type() === 'confirm') internalDialogs.push(dialog.message());
    await dialog.accept();
  });
  await page.getByRole('navigation', { name: 'Wiki chapters' }).getByRole('link', { name: 'Deployments' }).click();
  await expect(page).toHaveURL(/\/deployments$/);
  expect(internalDialogs[0]).toContain('Leave this page with an unsaved draft?');
  await page.getByRole('navigation', { name: 'Wiki chapters' }).getByRole('link', { name: 'Pods' }).click();
  await expect(read(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Retained draft')).toHaveCount(0);
  await expect(page.getByText('unsaved.png')).toBeVisible();
  await page.reload();
  await edit(page).click();
  await expect(editor(page)).toHaveValue(/This text should survive\./);
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(read(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Unsaved draft', { exact: true })).toHaveCount(0);
});

test('keeps a draft after a revision conflict and loads the latest saved text on request', async ({ page }) => {
  await page.goto('/wiki/kubernetes/services');
  await edit(page).click();
  await editor(page).fill('# Services\n\nMy revision.');
  await writeFile(join(root, 'kubernetes/chapters/networking/services.md'), '# Services\n\nAnother revision.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toContainText('Your draft was kept.');
  await expect(editor(page)).toHaveValue(/My revision/);
  await page.getByRole('button', { name: 'Load saved version' }).click();
  await expect(page.getByText('Another revision.')).toBeVisible();
  await edit(page).click();
  await expect(editor(page)).toHaveValue(/My revision/);
  await page.getByRole('button', { name: 'Use current revision' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('My revision.')).toBeVisible();
});

test('retains a previously uploaded image and editor text when another image fails validation', async ({ page }) => {
  await page.goto('/wiki/reverse-engineering/bitwise-operations');
  await edit(page).click();
  await editor(page).fill('Keep these notes and the valid attachment.');
  await editor(page).evaluate((node, data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'valid.png', { type: 'image/png' }));
    transfer.items.add(new File(['broken raster'], 'broken.png', { type: 'image/png' }));
    node.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, [...await imageBytes()]);
  await expect(editor(page)).toHaveValue(/!\[valid\].*!\[broken\]/s);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toContainText('Use a valid PNG');
  const draft = await editor(page).inputValue();
  expect(draft).toContain('Keep these notes and the valid attachment.');
  const savedReference = /!\[valid\]\(([^)]+)\)/.exec(draft)?.[1];
  expect(savedReference).toMatch(/assets\/images\/[a-f0-9-]+\.png$/);
  expect(draft).toMatch(/!\[broken\]\([^)]*pending-[^)]+\)/);
  await editor(page).fill(draft.replace(/!\[broken\]\([^)]+\)/, ''));
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved to disk.')).toBeVisible();
  await expectDecoded(page, 'valid');
  expect(await readFile(join(root, 'reverse-engineering/chapters/binary-operations/bitwise-operations.md'), 'utf8'))
    .toContain(savedReference!);
});

test('highlights C# identifiers and copies plain code in Preview and Read', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text: string) {
          if (sessionStorage.getItem('clipboard-denied')) throw new DOMException('Clipboard denied', 'NotAllowedError');
          sessionStorage.setItem('copied-code', text);
        },
      },
    });
  });
  await page.goto('/wiki/reverse-engineering/registers');
  await edit(page).click();
  const csharp = [
    'public static void Greet(string recipient)',
    '{',
    '    string name = "<guest> & friend";',
    '    Console.WriteLine(name);',
    '}',
  ].join('\n');
  await editor(page).fill([
    '# Registers', '', '```csharp', csharp, '```', '',
    '> ```C#', '> var count = 2;', '> ```', '',
    '```cs', 'int total = 3;', '```', '',
    '```', 'plain code', '```',
  ].join('\n'));
  await preview(page).click();

  const blocks = page.locator('.markdown .code-block');
  await expect(blocks).toHaveCount(4);
  const main = blocks.first();
  await expect(main.locator('.code-toolbar')).toContainText('C#');
  const method = main.locator('.hljs-title', { hasText: /^Greet$/ });
  const variable = main.locator('.hljs-variable', { hasText: /^name$/ });
  await expect(method).toBeVisible();
  await expect(variable).toBeVisible();
  await expect(main.locator('.hljs-params .hljs-variable')).toHaveText('recipient');
  await expect(main.locator('.hljs-title', { hasText: /^WriteLine$/ })).toBeVisible();
  expect(await method.evaluate(node => getComputedStyle(node).color))
    .not.toBe(await variable.evaluate(node => getComputedStyle(node).color));
  await expect(blocks.nth(1).locator('.hljs-variable')).toHaveText('count');
  await expect(blocks.nth(2).locator('.hljs-variable')).toHaveText('total');

  await main.getByRole('button', { name: 'Copy code' }).press('Enter');
  await expect(main.getByRole('status')).toHaveText('Copied');
  expect(await page.evaluate(() => sessionStorage.getItem('copied-code'))).toBe(csharp);

  await Promise.all([
    page.waitForEvent('dialog').then(dialog => dialog.accept()),
    page.getByRole('button', { name: 'Save changes' }).click(),
  ]);
  await expect(read(page)).toHaveAttribute('aria-pressed', 'true');
  const plain = blocks.last();
  await plain.getByRole('button', { name: 'Copy code' }).click();
  await expect(plain.getByRole('status')).toHaveText('Copied');
  expect(await page.evaluate(() => sessionStorage.getItem('copied-code'))).toBe('plain code');

  await page.evaluate(() => sessionStorage.setItem('clipboard-denied', 'true'));
  await main.getByRole('button', { name: 'Copy code' }).click();
  await expect(main.getByRole('status')).toHaveText('Could not copy');
});

test('recognizes all supported code fence labels in Read and Preview', async ({ page }) => {
  const examples = [
    ['csharp', 'string name = "Sam";'],
    ['python', 'def greet(name):\n    return f"Hi {name}"'],
    ['javascript', 'const count = 2;'],
    ['typescript', 'const count: number = 2;'],
    ['cpp', '#include <iostream>\nint main() { return 0; }'],
    ['c', '#include <stdio.h>\nint main(void) { return 0; }'],
    ['java', 'public class Greeting {}'],
    ['rust', 'fn greet() { println!("Hello"); }'],
    ['go', 'package main\nfunc main() {}'],
    ['php', '<?php echo "Hello"; ?>'],
    ['ruby', 'def greet\n  puts "Hello"\nend'],
    ['swift', 'let name: String = "Sam"'],
    ['kotlin', 'fun greet(): String = "Hello"'],
    ['sql', 'SELECT name FROM people WHERE id = 1;'],
    ['html', '<strong class="greeting">Hello</strong><script>window.codeRan = true</script>'],
    ['css', '.greeting { color: green; }'],
    ['bash', 'echo "Hello"'],
    ['powershell', '$name = "Sam"\nWrite-Output $name'],
    ['asm', 'mov x0, #1\nret'],
    ['dart', 'void main() { print("Hello"); }'],
    ['json', '{"name": "Sam"}'],
    ['yaml', 'name: Sam\nactive: true'],
    ['xml', '<note title="Hello" />'],
    ['markdown', '# Heading\n\n**Bold text**'],
    ['dockerfile', 'FROM alpine\nRUN echo "Hello"'],
    ['toml', '[project]\nname = "easywiki"'],
    ['ini', '[project]\nname=easywiki'],
    ['graphql', 'query People { people { name } }'],
    ['mermaid', 'flowchart LR\n%% Greeting\nA["Hello"] --> B["World"]'],
    ['text', '<strong>Plain text & symbols</strong>'],
    ['asm', 'mov eax, 1\nret'],
    ['unknown', '<strong>Unknown language fallback</strong>'],
  ];

  await page.goto('/wiki/easywiki-guide/markdown-practice');
  await edit(page).click();
  await editor(page).fill(examples.map(([label, code]) => ['```' + label, code, '```'].join('\n')).join('\n\n'));
  await preview(page).click();
  const codeBlocks = page.locator('.markdown .code-block pre > code');
  await expect(codeBlocks).toHaveCount(examples.length);
  const rendered = await codeBlocks.evaluateAll(blocks => blocks.map(block => ({
    code: block.textContent,
    highlighted: !!block.querySelector('span[class^="hljs-"]'),
  })));
  expect(rendered).toEqual(examples.map(([label, code]) => ({
    code, highlighted: label !== 'text' && label !== 'unknown',
  })));
  await expect(page.locator('.markdown .hljs-operator').filter({ hasText: '-->' })).toBeVisible();
  await expect(page.locator('.markdown script, .markdown pre > code strong')).toHaveCount(0);
  const previewHtml = await page.locator('.markdown').innerHTML();

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(read(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('.markdown').innerHTML()).toBe(previewHtml);
});

test('opens the built-in guide and shows the same Markdown examples in Read and Preview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /EasyWiki Guide/ }).click();
  await expect(page).toHaveURL(/\/wiki\/easywiki-guide\/how-to-use-easywiki$/);
  await expect(read(page)).toHaveAttribute('aria-pressed', 'true');
  const article = page.locator('.markdown');
  await expect(article.locator('mark')).toHaveText('highlighted text');
  await expect(article.locator('code', { hasText: /^==highlighted text==$/ })).toBeVisible();
  await expect(article.locator('.visual-callout')).toContainText('Write for your future self');
  const alt = 'The note and its image live in separate folders inside the same wiki.';
  await article.getByRole('img', { name: alt }).scrollIntoViewIfNeeded();
  await expectDecoded(page, alt);

  await edit(page).click();
  const guideSource = await editor(page).inputValue();
  expect(guideSource).toContain('| `**bold text**` | **bold text** |');
  expect(guideSource).toContain('```csharp');
  await editor(page).fill(guideSource + [
    '', '### A ==highlighted heading==', '',
    'An ==**important phrase**== with `==literal code==` and a raw <mark>tag</mark>.',
  ].join('\n'));
  await preview(page).click();
  await expect(article.locator('mark')).toHaveCount(3);
  await expect(article.locator('mark strong')).toHaveText('important phrase');
  await expect(article.locator('code', { hasText: /^==literal code==$/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'A highlighted heading' }))
    .toBeVisible();

  await read(page).click();
  await expect(article.locator('mark')).toHaveCount(1);
  await expect(article.locator('mark')).toHaveText('highlighted text');
  page.once('dialog', dialog => dialog.accept());
  await article.getByRole('link', { name: 'Markdown practice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Markdown practice', exact: true })).toBeVisible();
});
