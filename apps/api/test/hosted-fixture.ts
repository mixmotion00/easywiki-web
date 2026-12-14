import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Wiki } from '@easywiki/contracts';

const success = 'ghu_fixture';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="blue"/></svg>';

export function githubFixture() {
  const files = new Map<string, { sha: string; mode: string; body: string }>();
  const calls: string[] = [];
  function add(path: string, body: string, mode = '100644') {
    files.set(path, { sha: createHash('sha1').update(path).digest('hex'), body, mode });
  }
  for (const [id, title] of [['cqrs', 'CQRS'], ['python-automation', 'Python automation']]) {
    const wiki: Wiki = {
      schemaVersion: 1, id, title, description: '', chapters: [{
        id: 'basics', title: 'Basics', pages: [
          { id: 'intro', title: 'Introduction', path: 'chapters/basics/intro.md' },
          { id: 'next', title: 'Next page', path: 'chapters/basics/next.md' },
        ],
      }],
    };
    add(`${id}/wiki.json`, JSON.stringify(wiki));
    add(`${id}/assets/images/diagram.svg`, svg);
    add(`${id}/chapters/basics/intro.md`, [
      '# Introduction', '## Details', 'Private repository text.', '[Continue](next.md#outcome)',
      '![Diagram](../../assets/images/diagram.svg)', '![External](https://example.invalid/hidden.png)',
      '<script>window.markdownScriptRan = true;</script>',
    ].join('\n\n'));
    add(`${id}/chapters/basics/next.md`, '# Next page\n\n## Outcome\n\nSecond page.');
  }
  add('linked/wiki.json', '../cqrs/wiki.json', '120000');
  add('invalid/wiki.json', '{}');
  add('cqrs/assets/images/linked.svg', '../../python-automation/assets/images/diagram.svg', '120000');

  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    calls.push(path);
    if (url.origin === 'https://github.com' && path === '/login/oauth/access_token') {
      assert.equal(init?.method, 'POST');
      const body = init.body as URLSearchParams;
      assert.equal(body.get('client_secret'), 'fixture-secret');
      assert.equal(body.get('code'), 'fixture-code');
      assert.match(body.get('code_verifier') ?? '', /^[a-zA-Z0-9_-]{43}$/);
      return Response.json({ access_token: success, expires_in: 28_800 });
    }
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + success);
    assert.equal(init?.method, undefined);
    if (path === '/user/installations?per_page=100&page=1') return Response.json({ installations: [{ id: 8 }] });
    if (path === '/user/installations/8/repositories?per_page=100&page=1') {
      return Response.json({ repositories: [{ id: 42, full_name: 'example/wiki-content', default_branch: 'wiki/main' }] }, {
        headers: { Link: '<https://api.github.com/user/installations/8/repositories?page=2>; rel="next"' },
      });
    }
    if (path === '/user/installations/8/repositories?per_page=100&page=2') return Response.json({ repositories: [] });
    if (path === '/repos/example/wiki-content/git/trees/wiki%2Fmain?recursive=1') {
      return Response.json({
        truncated: false,
        tree: [...files].map(([path, { sha, mode, body }]) => ({ path, sha, mode, size: Buffer.byteLength(body), type: 'blob' })),
      });
    }
    for (const { sha, body, mode } of files.values()) {
      if (path === `/repos/example/wiki-content/git/blobs/${sha}`) {
        assert.notEqual(mode, '120000');
        return new Response(body);
      }
    }
    assert.fail(`Unexpected GitHub request ${path}`);
  };
  return { request, calls };
}
