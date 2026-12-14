# Knowledge Workspace — local MVP implementation specification

## 1. Mission and execution rules

Act as a senior Angular and TypeScript engineer. Implement a working, local-first, multi-wiki application in the current VS Code workspace, from this specification. The owner will use Codex to maintain the project. Do not stop after creating a plan or scaffolding: implement the MVP, run the tests, verify the build and document how to use it. Work in the phases below, checking each phase before moving on. If the session ends, preserve progress in `docs/IMPLEMENTATION_STATUS.md` so a new session can resume.

Environment: Apple Silicon Mac M1, macOS, VS Code, Docker installed. Inspect the workspace and installed tooling first. Use a supported stable Angular version and compatible Node.js LTS; record exact versions and commit the npm lockfile. Do not install global tools, change machine-wide settings, use sudo, access external accounts or deploy anything without explicit approval. Request normal sandbox permissions if needed; never weaken them. Do not overwrite existing user files. Keep all changes within the project directory.

## 2. Product scope

A single application hosts multiple independent knowledge wikis. The user can create a wiki, browse its chapters and pages, add or edit Markdown, paste/upload images, preview changes, and save changes to disk. Every wiki shares a modular rendering engine. Future deployment will use private GitHub repositories and Cloudflare Workers/Access, but no live cloud integration is part of this MVP.

Seed two independent sample wikis with original, short, accurate educational content and locally generated SVG illustrations: Kubernetes & Microservices (pods, services, deployments); Reverse Engineering Fundamentals (registers, stack memory, bitwise operations). Keep examples educational and self-contained. Do not fetch remote images or copy third-party content. Use only a simple static example plugin now; no interactive simulator required.

## 3. Technology and architecture

- Frontend: Angular standalone components, TypeScript, Angular Router, Signals for UI state, plain CSS with design tokens (no heavy UI framework required). Use CodeMirror only if readily compatible; an accessible textarea is sufficient for the MVP.
- Backend: small Node.js TypeScript HTTP API using Fastify or Express (choose one and document why). Bind to loopback only. Angular dev server proxies `/api` to the API on port 3000; Angular uses port 4200. Use same-origin requests and no permissive CORS.
- Storage: Markdown, JSON and image files on the local filesystem. No database, Redis, Kubernetes, or cloud service. Define a storage interface independent of Node filesystem and HTTP framework. Implement a local filesystem adapter; document a future GitHub adapter, do not implement it now.
- Markdown: use a maintained parser such as Marked and a suitable sanitizer. Render a sequence of text/Markdown blocks and registered visual blocks. Read and preview share one renderer. Syntax-highlight code with a compatible library if practical. Raw HTML and arbitrary scripts in Markdown are not supported.
- Plugins: compiled Angular components registered by name; validated JSON config (Zod or equivalent). Core renderer must not contain per-plugin logic. No runtime executable code, dynamic remote imports, `eval`, or arbitrary HTML. Provide one example `callout` or `image-card` plugin and a plugin authoring guide. Standard Markdown images remain supported without a plugin.
- Docker: optional ARM64-compatible Docker Compose workflow with Node containers, bind-mounted content and loopback-published ports. Native npm development is the primary path. Do not require Docker to use the application. If Docker is unavailable, document that rather than reporting it tested.

Suggested structure (adapt where Angular tooling requires it):

```text
knowledge-workspace/
├── IMPLEMENT.md
├── AGENTS.md
├── README.md
├── apps/
│   ├── web/                  # Angular app
│   └── api/                  # Node TypeScript API
├── packages/
│   └── contracts/            # shared DTOs and validation schemas
├── content/
│   ├── kubernetes/
│   │   ├── wiki.json
│   │   ├── chapters/
│   │   └── assets/images/
│   └── reverse-engineering/
│       ├── wiki.json
│       ├── chapters/
│       └── assets/images/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── PLUGIN_GUIDE.md
│   └── IMPLEMENTATION_STATUS.md
├── compose.yaml
└── package.json              # npm workspace and root commands
```

Keep dependencies lean. Preserve the boundaries: frontend features → API client → API application services → storage interface → filesystem adapter. UI never reads host filesystem directly. A single wiki is portable as a directory, with all references relative to its root or current page. The platform does not hardcode the sample wiki IDs. Discover wikis from valid manifests in the configured content root.

## 4. User experience

Build a polished, responsive, accessible documentation UI, inspired by professional documentation sites rather than copying proprietary interfaces. Use consistent typography, restrained color, light/dark theme, keyboard focus, and clear empty/loading/error states.

Dashboard `/`: list wiki cards (title, description, chapter/page count); create wiki dialog (title, slug, description). Newly created wiki becomes available without restarting. Each wiki has independent navigation. Add a back-to-dashboard control.

Reader `/wiki/:wikiId/...`: sidebar chapter/page tree, breadcrumb, article area, heading navigation if straightforward. Default to Read mode. Show controls for Read / Edit / Preview. Use responsive sidebar on smaller screens. Render paragraphs, headings, lists, tables, fenced code, links and images. Images have alt text and remain within article width. No content is fetched from external image hosts by default.

Editor: create chapters and pages; edit Markdown text; support image file picker, drag/drop and clipboard paste; insert Markdown reference automatically at cursor where practical. Display save, cancel and preview controls; show dirty state and warn before leaving an unsaved draft. Store text drafts in browser local storage keyed by wiki/page, not credentials; clear only after confirmed save or explicit discard. If pending image blobs are not persisted across reload, warn clearly and document it. Preview uses draft text and pending image object URLs, with cleanup on discard. Read mode shows saved content, never silently switches to a draft. On save, persist to disk and refresh current page. Make errors visible; do not lose text on failed save.

## 5. Content model and persistence

Each `wiki.json` contains schemaVersion, stable id, title, description, and ordered chapters/pages (page IDs, titles and relative Markdown paths). Use unique validated slugs. Keep files and metadata consistent when creating chapters/pages. Do not allow accidental overwrites; handle duplicate names explicitly. Use a lightweight revision (e.g. SHA-256 of file content) on reads and compare on save; if another editor changed a page, report conflict and retain draft. Serialize writes per wiki where needed, and use atomic temp-file rename for individual file writes. Document that multiple-file operations are not fully transactional; clean up partial creations safely or report errors with recovery instructions. Never delete user content as a recovery shortcut.

Images: accept PNG, JPEG, WebP and GIF (bounded size, e.g. 5 MiB), validate actual content and dimensions where practical, generate safe unique names, and store under `assets/images/` within the selected wiki. Trusted seed SVGs may be served as images; do not accept arbitrary uploaded SVG/HTML in MVP. Use correct media type and `X-Content-Type-Options: nosniff`. Resolve relative Markdown image links through a wiki-scoped asset endpoint, not via raw filesystem paths. Use relative Markdown references that remain portable. Upload pending images before saving Markdown, report failures, and avoid silently discarding unsaved content. Document possible orphan files if page save fails after upload; do not implement destructive automatic cleanup.

Suggested API (adapt names if needed, keep typed contracts and consistent errors):

- GET `/api/wikis` — discover/list wikis.
- POST `/api/wikis` — create wiki.
- GET `/api/wikis/:wikiId` — manifest and navigation.
- POST `/api/wikis/:wikiId/chapters` — create chapter.
- POST `/api/wikis/:wikiId/pages` — create page within chapter.
- GET `/api/wikis/:wikiId/pages/:pageId` — Markdown and revision.
- PUT `/api/wikis/:wikiId/pages/:pageId` — update Markdown with expected revision.
- POST `/api/wikis/:wikiId/assets` — upload image using multipart.
- GET `/api/wikis/:wikiId/assets/:assetPath` — retrieve image safely.

Validate request schemas, content size and types; do not allow browser-supplied arbitrary absolute paths or unrestricted repository names. Reject path traversal (including encoded paths and symlinks escaping root), enforce per-wiki isolation and use safe file resolution for reads and writes. API must accept only intended local hosts/origins, reject cross-origin mutations and unexpected content types, and use CSRF protection or a strict same-origin mutation check including multipart uploads. Local development is single-user, not production authentication. Do not bind a development server to the public network. Do not store secrets or personal information in seed content. Sanitize Markdown output and links; restrict asset URLs to supported safe paths; do not bypass Angular security trust checks for unsanitized content.

## 6. Rendering plugin contract

Support a fenced block convention, for example:

````markdown
# Kubernetes Pods

A pod is a deployable unit in Kubernetes.

```visual
{"type":"callout","version":1,"data":{"title":"Key concept","text":"Containers in a pod share a network namespace."}}
```
````

Use the parser's fenced-code tokens, not fragile regular expressions over raw Markdown. Each plugin definition supplies a unique type, version, configuration validator and Angular component. Pass validated data through typed inputs using a dynamic component outlet. Unknown plugin types, unsupported versions or invalid JSON show a readable nonfatal placeholder in both reader and preview. Normal fenced code remains ordinary code. No plugin should need renderer changes beyond registration. Plugin documentation must explain how to add, test and register a new plugin, and how future interactive components will manage their own Signals state. Do not implement generic scripting or simulators yet.

## 7. Implementation phases

1. Inspect environment and initialize npm workspace, Angular and API. Add root scripts `npm run dev`, `npm run build`, `npm test`; use a portable concurrent process runner or equivalent for dev. Create AGENTS.md with durable architecture and security rules. Record decisions and setup steps.
2. Implement local filesystem storage, validation, seed content and API. Test project discovery, create/read/update, revision conflict and path isolation. Build a shared dashboard and navigation from real API data.
3. Implement shared Markdown renderer, reader, read/edit/preview controls, page/chapter creation, drafts and save flow. Test saved changes survive API/browser restart and different wikis remain isolated.
4. Implement local image upload and preview, standard Markdown image rendering, and the sample visual plugin. Test uploads, persistence, invalid plugin handling, malicious Markdown and rejected paths.
5. Polish UI, accessibility, responsive layout, themes and failure states. Add optional Docker setup, README, plugin guide and architecture notes. Run the full checks and fix failures. If browser automation is possible, add/run a minimal Playwright smoke flow; if browser automation cannot run, provide manual steps and explicitly disclose the blocker. Never mark an unexecuted test as passing.

After each phase update `docs/IMPLEMENTATION_STATUS.md` with completed work, tests executed and results, known limitations, and the next phase. Do not ask for routine design decisions already covered here. If materially blocked, explain the exact blocker and continue independent work where safe.

## 8. Acceptance criteria

- `npm install` (or `npm ci` once lockfile exists) and documented root commands work on compatible Apple Silicon Node. `npm run dev` starts frontend and API; open `http://localhost:4200`.
- Dashboard displays two seeded wikis and can create a third; independent wiki navigation works after reload.
- Create chapter/page, edit Markdown, preview, save, reload, and see persisted content in both UI and local files.
- Paste or upload an image and display it in preview and after saving/reload, with correct wiki scoping.
- Read and preview render the same saved content identically. The sample plugin renders in both. Invalid and unknown plugin blocks don't crash the page.
- Unsafe HTML/script input does not execute. Unauthorized path access, cross-wiki traversal, invalid uploads and revision conflicts are rejected.
- Production build and automated tests pass. Record actual command output/status and any skipped checks. No live cloud account, paid dependency, database or credential needed.
- README describes starting/stopping, data location, backup (copy content directory), native and optional Docker paths, troubleshooting, adding a wiki and adding a plugin.

## 9. Explicitly deferred

GitHub REST integration and private repositories per wiki; Cloudflare Workers hosting and Access authentication; production authorization and secure cloud asset delivery; sync/caching; interactive simulators, Mermaid and charts; search; rich-text editor; collaboration; version-history UI; automated cloud repo creation. Describe future integration boundaries, not pretend these features exist. Keep local demo loopback-only until production authentication is implemented.

## 10. Final delivery

Summarize the files created, architectural choices, exact commands to run, completed acceptance criteria, checks actually executed, and remaining limitations. Leave a runnable application in the workspace, not merely sample snippets or a design document. Do not claim deployment or testing you have not performed.
