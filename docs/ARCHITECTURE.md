# Architecture

Angular standalone components use the Router for navigation and Signals for UI state. The dashboard and reader load in separate route chunks. The web app calls a typed client which makes same-origin requests. Angular proxies `/api` to Fastify on port 3000. Fastify supplies request limits, a streaming multipart plugin and an injection interface for API tests. The Fastify routes validate HTTP data with the shared Zod contracts.

```mermaid
flowchart LR
  A[Angular reader and dashboard] --> B[Typed WikiApi client]
  B --> C[Fastify routes]
  C --> D[WikiService]
  D --> E[WikiStorage interface]
  E --> F[FilesystemStorage]
  F --> G[Per-wiki JSON, Markdown and images]
```

## Storage and writes

The content root is a trusted local directory. Each wiki has a schema version 1 manifest with its ordered chapters, wiki-wide unique page IDs and relative Markdown paths. The service discovers directories from valid manifests and keeps a write queue per wiki. Requests for separate wikis can proceed independently. Reads return SHA-256 revisions computed from the file bytes. A page save compares the expected revision before writing. Revisions detect stale API clients and completed external edits. Run one API process per content root and finish any manual file edits before saving from the app.

Writes use a synced temporary file in the destination directory. Updates replace the target by atomic rename. Creates publish by an exclusive hard link from the temporary file and remove that temporary name, keeping existing paths intact. Creating a page writes the Markdown before publishing the updated manifest. This sequence spans two files. If manifest publication fails, the API reports the unpublished path so the user can back up the wiki and repair the manifest or move the file before retrying. If an image upload succeeds before a page save fails, the draft remembers the uploaded reference. Interruption before the upload response can leave an unreferenced file. Cleanup is manual after checking references and taking a backup.

Browser storage contains text, the expected revision and the references of pending images. It is scoped by origin, wiki and page. Object URLs are created for pending raster files and revoked when uploaded, discarded or left behind through navigation. Preview accepts those editor-created URLs on the app's current origin, including ZIP releases. Reloads restore text and mark missing files. Read renders the last confirmed server document and Preview uses the draft while editing.

Page saves first check which removed image references are eligible for deletion. The API compares the page revision and checks the proposed removals again before saving. It writes the page first and removes confirmed assets only when the wiki's saved pages can be checked and no remaining reference is found. A cleanup failure is reported with the successful page save.

## Request and rendering boundaries

- The API binds to `127.0.0.1:3000` and checks the request Host against accepted local addresses. Mutations require an exactly matching HTTP Origin, and when present `Sec-Fetch-Site` must be same-origin. JSON and multipart use separate endpoints. CORS is left disabled.
- Manifest paths and route parameters follow separate allowlists. The filesystem adapter walks each wiki path, checks containment, rejects symlinks and opens files with no-follow protection. The model assumes a trusted operating-system account and a single API instance. Coordinate manual changes with the API, especially during saves.
- Uploads are checked for format signatures, matching MIME types, successful decoding and bounded dimensions. SVGs stored by the owner can be served as wiki assets. Asset responses use a matching media type, `nosniff` and a sandbox content security policy.
- Read and Preview use the same Marked token renderer. Raw HTML is escaped. Markdown images resolve to a validated path under the active wiki's `assets/images/`, or to an object URL from the editor. Markdown links support matching local wiki pages, heading fragments and HTTP, HTTPS or mailto URLs. DOMPurify applies a tag and attribute allowlist to the generated HTML before it is wrapped for Angular's HTML binding. The renderer sends visual data through the compiled registry and Zod validation independently of Markdown HTML.
- The optional Compose workflow publishes only port 4200 to host loopback. Inside the container, Angular binds to the container network interface while the API remains on private loopback.

## GitHub Pages and private repositories

The Pages build uses hash routes and a repository picker. Its read-only Fastify API binds to loopback and has a separate HTTPS entry point behind a reverse proxy. It exchanges the GitHub authorization code with state and PKCE, and trades a one-time handoff ticket for a tab session. The GitHub user token stays server-side. The front end can use the API across origins through a configured CORS origin and bearer sessions.

A GitHub repository is a content root in this build. `GitHubStorage` implements `WikiReadStorage` and reads regular Git blobs that belong to the selected wiki. The hosted and local APIs share the reader, manifest validation and Markdown renderer. Private images use signed URLs scoped to the active session, repository and wiki. The GitHub client uses the signed-in user's access token for repository discovery and file access.

Hosted writes would need conditional checks against repository revisions and atomic multi-file commits. Setup instructions are in [GitHub Pages setup](GITHUB_HOSTING.md).
