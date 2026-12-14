# Implementation status

## Phase 1 · Workspace and tooling

Inspected the initially empty workspace aside from the specification. The host is Darwin arm64, with Node 24.12.0, npm 11.6.2, Google Chrome and Docker Compose 2.40.3-desktop.1. Docker daemon access was denied in the default sandbox. The npm registry required normal network escalation. Selected Angular 21.2 and Node 24 LTS for compatibility with the installed runtime, plus Fastify 5 for a small API with a maintained streaming multipart plugin and in-process request tests.

Added the npm workspace, scripts, TypeScript settings, loopback dev proxy, and workspace rules. The initial npm install completed successfully and generated the lockfile.

## Phase 2 · Filesystem and API

Added shared schemas, the filesystem adapter and wiki service, Fastify endpoints, and two independent seed wikis with six pages and original SVG diagrams. The API TypeScript build passed. The first `npm test` passed all 6 API tests covering discovery, persistence after reopen, concurrent saves, revision conflicts, same-origin checks, path isolation, and raster upload validation.

## Phase 3 · Dashboard, reader and drafts

Connected the Angular dashboard and independent wiki routes to the API. Implemented chapter and page creation, accessible navigation, Read/Edit/Preview, browser text drafts, save and cancel, and revision recovery. The first Chrome Playwright run passed 4 smoke tests covering dashboard-to-reader navigation, mobile layout, theme persistence, wiki/chapter/page creation, disk writes, restoration in a fresh browser context, navigation guards, and conflict recovery.

## Phase 4 · Markdown, images and visual blocks

Added the shared Marked and DOMPurify renderer, selected highlight.js languages, locally scoped Markdown images, editor object URLs for file picker, drop and paste, and the compiled callout plugin. The first Chrome run verified file picker and a clipboard event, decoded object URLs and saved images, Read/Preview parity, invalid/missing plugins, inert raw HTML and external image rejection. A drag/drop and partial upload retry regression test was added for the final run. Multi-file write and pending image limitations are in the architecture notes and README.

## Phase 5 · Polish and final verification

Added responsive layout, keyboard focus and navigation, persistent themes, Compose, the README, architecture notes and the plugin guide. The initial sandboxed Angular build aborted. The host build then exposed an oversized initial bundle, which was resolved by loading the dashboard and reader by route.

### Final checks

Verified on Darwin arm64 with Node 24.12.0, npm 11.6.2, TypeScript 5.9.3, Angular framework 21.2.26 and CLI 21.2.31, Fastify 5.12.8, and Chrome 158.0.8127.88.

| Check | Result |
| --- | --- |
| `npm ci --cache .npm-cache --offline --no-fund --no-audit` | Exit 0, installed 512 packages from the lockfile. |
| `npm test` | Exit 0, 6 API tests passed. |
| `npm run build` | Exit 0 after normal host execution approval. Initial Angular bundle 281.37 kB raw and 76.33 kB estimated transfer. |
| `npm run dev` and `npm run test:browser` | Both dev processes started and served the local API through Angular. The final Playwright run passed all 5 Chrome tests in 10.9 seconds, including drag/drop and retry after a partly successful upload. |
| Compiled Fastify API | Started `apps/api/dist/main.js` and fetched the seeded Pods page over IPv4 loopback. |
| `docker compose config --quiet` | Exit 0. |
| Docker Compose runtime | Docker Compose 2.40.3 and engine 29.0.1 ran the pinned Node 24.12.0 arm64 image from an isolated checkout in a temporary directory. The dashboard, API proxy and Pods page with the SVG loaded at localhost in Chrome. A direct bind from the macOS Documents checkout stalled before container startup. Docker Desktop retained an IPv4 port listener after the temporary resources were removed. Native verification completed through localhost on IPv6. |

Pending image files live in memory and text drafts live in browser storage. Page creation and saving with images span multiple files. The README and architecture notes cover recovery and backups. GitHub storage, Cloudflare hosting and other integrations remain future milestones.

## Code block highlighting and copy

Registered C# highlighting for `csharp`, `cs`, and `c#`, with distinct colors for common variable declarations, parameters, and method names. Code blocks in Read and Preview have a keyboard-accessible copy button and clipboard feedback.

`npm run build` and all 6 API tests passed. The default browser test ports were occupied, so the full Playwright suite ran against an isolated copy on ports 14200 and 13000. All 6 Chrome tests passed, including C# highlighting, nested and unlabeled fences, exact text passed to a test clipboard, and denied clipboard access.

## Built-in guide and inline highlighting

Added a discoverable EasyWiki Guide with an editable Markdown reference and a practice page. Read and Preview render `==text==` as inline highlighting. The guide demonstrates formatted text, headings, lists, tables, links, code copying, images, callouts and the editing workflow.

`npm run build` and all 6 API tests passed. All 7 Chrome tests passed in an isolated checkout on alternate localhost ports. The guide test verified discovery, source editing, formatted examples in Read and Preview, literal code, inert raw HTML, and navigation to the practice page. A read-only API request also confirmed that the running dev server serves the guide.

## Offline ZIP releases

`npm run package:offline` packages the locally built app. The release also includes Node 24 and the API runtime dependencies from the lockfile. The packaged launcher serves the browser app and API together on IPv4 loopback. The app opens wikis from a separate home-directory folder and supports an `EASYWIKI_CONTENT_ROOT` override.

| Check | Result |
| --- | --- |
| `npm test` | All 6 API tests passed with isolated content. |
| `npm run package:offline -- all` | Production build and all six archives succeeded on macOS ARM64 after host execution approval for Angular and downloads. The sandboxed Angular invocation exited with an abort. |
| `unzip -tq` for each archive | All six archives passed integrity checks. |
| Extracted macOS ARM64 launcher with Chrome | The dashboard, direct page URL, rendered image, origin check, and raster image upload worked. The uploaded image was still available after restarting with the same temporary content directory. |
| Extracted Linux ARM64 launcher in Debian with Docker `--network none` | The HTML and API responded on loopback and the bundled Sharp processed an image. |

The Windows and Intel builds were packaged on macOS. Runtime checks were limited to macOS ARM64 and Linux ARM64.

## Open and create local project folders

The dashboard opens the desktop folder chooser for **Create Wiki Project** and **Browse Project**. The API creates a version 1 manifest exclusively in an empty folder, or validates the selected folder's existing manifest. The filesystem adapter uses the selected directory as the wiki root for the running session.

| Check | Result |
| --- | --- |
| `npm test` | All 7 API tests passed, including empty-folder validation, malformed or missing manifests, and reopening a project from a different folder. |
| `npm run test:browser` | All 8 Chrome tests passed. The browser tests simulate the desktop chooser response and cover project navigation and startup errors. |
| `npm run package:offline -- all` and `unzip -tq` | All six version 1.0.1 archives built and passed archive checks. |
| Extracted macOS ARM64 release | Both startup actions rendered in Chrome. The reader and upload checks passed with temporary content on an alternate port because port 3210 was occupied. Native chooser interaction was simulated in browser and API tests. |

## Browse projects from any page

The top bar now keeps **Browse Project** available on the dashboard and in the reader. Project navigation uses the existing draft guard. The packaged launcher reports when an older instance may be occupying port 3210.

| Check | Result |
| --- | --- |
| `npm test` | All 7 API tests passed with isolated content. |
| `npm run test:browser` | All 9 Chrome tests passed. The new test switched projects with a simulated chooser, checked that canceling navigation kept the current edit open, and confirmed that returning to the original wiki restored its draft. |
| `npm run package:offline -- all` and `unzip -tq` | All six version 1.0.2 ZIPs built and passed archive checks. |
| Extracted macOS ARM64 release | With version 1.0.0 running on port 3210, the new launcher printed instructions and exited. A temporary extraction on an alternate port passed the Chrome startup and reader checks, including the top-bar Browse action and chooser cancellation. |

## Image preview, confirmed image removal, and project folders

| Check | Result |
| --- | --- |
| `npm test` | All 8 API tests passed with isolated content. Coverage includes confirmation before image removal, preservation of other referenced files, and passing the actual project root to the desktop opener. |
| `npm run test:browser` | All 9 Chrome tests passed after synchronizing the test dialogs. The tests cover canceling removal, confirming removal, and the Open Project Folder request. The desktop opener is simulated. |
| Extracted macOS ARM64 release with Chrome | An attached image decoded in Preview before saving. Canceling the save kept the preview, and discarding the draft revoked its object URL. Used a temporary wiki and an alternate loopback port. |
| `npm run package:offline -- all` and `unzip -tq` | All six version 1.0.3 ZIPs built and passed archive checks. |

## Built-in Markdown guide and local port

| Check | Result |
| --- | --- |
| `npm test` | All 9 API tests passed. The new test covers the default, malformed port settings, custom ports, and the packaged host and origin checks. |
| `npm run test:browser` | All 10 Chrome tests passed. The guide opens in a new tab, renders its image and Markdown source, and keeps the original draft open. |
| Extracted macOS ARM64 ZIP | The launcher rejected an invalid port, read the updated config on restart, and served the guide and its image on port 14321 with an empty content directory. A request with a mismatched Host was rejected. |
| `npm run package:offline -- all` and `unzip -tq` | All six version 1.0.4 ZIPs built and passed archive checks. |

## Syntax highlighting for 30 code fence labels

| Check | Result |
| --- | --- |
| `npm test` | All 9 API tests passed. |
| `npm run test:browser` | All 11 Chrome tests passed. The new test covers all 30 labels, ARM and Intel x86 assembly, literal plain text, escaped HTML, the unknown-label fallback, and Read and Preview parity. |
| Direct renderer check | Each highlighted sample emitted at least one token styled by EasyWiki. |
| Extracted macOS ARM64 ZIP | Chrome highlighted Python, Mermaid, and JSON in Preview and kept plain text literal. Used a temporary project and an alternate loopback port. |
| `npm run package:offline -- all` and `unzip -tq` | All six version 1.0.5 ZIPs built and passed archive checks. |

## Windows x64 offline package

| Check | Result |
| --- | --- |
| `npm.cmd run package:offline` with Node 22.20.0 | The script exited before building and reported the Node 24 LTS requirement. |
| `npm.cmd run package:offline` with Node 24.12.0 and npm 11.6.2 | The production build completed and created `dist/releases/EasyWiki-1.0.5-win32-x64.zip`. |
| `tar.exe -xf` on the Windows x64 ZIP | The archive extracted successfully. The launcher and app files were present, and bundled Node 24.12.0 loaded sharp 0.35.6. |

## Read-only GitHub Pages build

The hosted build uses GitHub App sign-in and discovers multiple wikis in one authorized content repository. The local editor and its tests use isolated filesystem roots. Local tests generate the wiki fixtures they previously loaded from the removed sample folders.

| Check | Result |
| --- | --- |
| `npm.cmd run build` and `npm.cmd run build -w @easywiki/api` | The local production build and hosted API compiled with Node 24.12.0 and npm 11.6.2. |
| `EASYWIKI_BROWSER_CHANNEL=chrome npm run test:pages` | The Pages build and hosted Chrome test passed under `/EasyWiki/`. The test uses a real loopback API and simulated GitHub responses to cover sign-in, private images, repository selection, deep links, and sign-out. |
| `node apps/api/dist/hosted-main.js` from PowerShell with loopback URLs and placeholder credentials | The API started on an available IPv4 loopback port. A `curl.exe` CORS preflight to `/api/repos` from the configured frontend origin returned HTTP 204. |
| `npm.cmd test` | On the final Windows run, 9 of 10 tests passed, including the new hosted API test. The existing filesystem-boundary test stopped at symbolic link creation with `EPERM`. Earlier runs also reported intermittent local write failures that passed on rerun. This sandbox needed a temporary `tsx` preload because `os.userInfo()` failed. |
| Local Playwright suite against the built app in packaged mode | All 11 local browser tests passed in installed Chrome on loopback with an isolated content root. |

Live GitHub sign-in and publication are pending GitHub App and API host setup. See [GitHub Pages setup](GITHUB_HOSTING.md).

## Clean GitHub Pages publication copy

The local `easywiki-web` copy starts with an empty Git history and contains the current reviewed source, Pages workflow, and bundled guide. Its ignore rules also cover local environment files and private key formats.

| Check | Result |
| --- | --- |
| `npm.cmd ci --offline --no-audit --no-fund` in the clean copy | Installed from the checked-in lockfile using the local cache. |
| `npm.cmd run build:pages -- --base-href /easywiki-web/` and `npm.cmd run build -w @easywiki/api` in the clean copy | Both builds passed. The browser output declares `/easywiki-web/` as its base path. |
| `git add --dry-run --all` in the clean copy | The first commit includes 81 reviewed files. The dependency and build directories remain ignored. |

## Hosting the API behind a public Node port

`start:hosted:proxy` keeps the hosted API on IPv4 loopback and runs a separate HTTP proxy on the platform's `PORT`. On Render it uses `RENDER_EXTERNAL_URL` when an explicit API origin is absent.

| Check | Result |
| --- | --- |
| `npm.cmd run build -w @easywiki/api` | The API and public proxy compiled on Node 24. |
| `EASYWIKI_BROWSER_CHANNEL=chrome npm run test:pages` | Passed with the Pages app and simulated GitHub login routed through the new HTTP proxy. |
| `node apps/api/dist/hosted-main.js --platform-proxy` with placeholder credentials and an example `RENDER_EXTERNAL_URL` | The API used a loopback port and the proxy used the assigned `PORT`. The health check returned 200, the allowed CORS preflight returned 204, and an unexpected origin or host got 403. |

The public hosting steps are in [GitHub Pages setup](GITHUB_HOSTING.md#run-the-api-on-a-render-web-service). Live hosting still requires the GitHub App credentials in the service environment.
