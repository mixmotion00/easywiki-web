# Host EasyWiki on GitHub Pages

The hosted app signs in through a GitHub App. After sign-in, it lists the repositories accessible to both your GitHub account and the GitHub App. Choose a repository, then choose a wiki. Edit and commit content through GitHub or the local EasyWiki editor.

## 1. Prepare the private content repository

Create one private repository, for example `wiki-content`. Put one EasyWiki directory per wiki at its root on the default branch.

```text
wiki-content/
├── cqrs/
│   ├── wiki.json
│   ├── chapters/
│   └── assets/images/
├── game-dev/
│   └── wiki.json
└── python-automation/
    └── wiki.json
```

Keep each folder name equal to the `id` in its version 1 manifest. The [bundled guide](../content/easywiki-guide/wiki.json) shows how the manifest points at Markdown pages. Put images below that wiki's `assets/images/` directory and use relative links from the page. The hosted reader discovers manifests directly and reads regular Git files. A repository whose Git tree listing exceeds GitHub's size limit needs to be split into smaller repositories. [Git tree limits](https://docs.github.com/en/rest/git/trees#get-a-tree)

## 2. Register a GitHub App

In GitHub, open **Settings → Developer settings → GitHub Apps → New GitHub App**. Use the Pages URL as the homepage and set the callback to the API's public HTTPS URL followed by `/auth/callback`, for example `https://wiki-api.example.com/auth/callback`. Keep device flow, webhooks, and the installation-time OAuth callback disabled for this setup. Enable expiring user access tokens if the registration offers that choice. [Registering a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)

Under repository permissions, give the app **Contents: Read-only** and keep the default **Metadata: Read-only** permission. Install the app on **Only select repositories** and select `wiki-content`. Copy the app's **Client ID** and generate a **Client secret** for the API environment. GitHub may require organization approval to install the app on an organization-owned repository. [GitHub App user access](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)

## 3. Run the read-only API

Use Node 24 and the checked-in npm lockfile. The hosted API is a separate entry point from the local editor. Add the settings below to your backend host's environment variables before running the start command. If you start the API from a terminal, set the variables in that same terminal so `npm` and the API inherit them.

| Variable | Value |
| --- | --- |
| `EASYWIKI_HOSTED_FRONTEND_URL` | Exact Pages URL with its trailing slash, for example `https://example.github.io/EasyWiki/`. |
| `EASYWIKI_HOSTED_API_URL` | Public HTTPS origin of the API, for example `https://wiki-api.example.com`. |
| `EASYWIKI_HOSTED_PORT` | IPv4 loopback port, `3001` by default. |
| `EASYWIKI_GITHUB_CLIENT_ID` | The GitHub App's Client ID. |
| `EASYWIKI_GITHUB_CLIENT_SECRET` | The GitHub App's Client secret, stored on the API host. |

Build and start the API from the EasyWiki checkout on the API host.

```sh
npm ci
npm run build:contracts
npm run build -w @easywiki/api
npm run start:hosted -w @easywiki/api
```

Route the API's HTTPS hostname through your reverse proxy to `127.0.0.1:3001`. Preserve the public `Host` header and forward the `/auth/` and `/api/` paths. Keep callback and image query strings out of proxy logs. Allow outbound HTTPS to `github.com` and `api.github.com`.

Run one API process. It keeps GitHub credentials and EasyWiki sessions in memory. Each session lasts up to one hour and ends on API restart. The browser stores an EasyWiki session in the current tab so a reload keeps the user signed in. The Pages origin must be trusted. If you publish unrelated or untrusted projects under the same `github.io` origin, assign EasyWiki a dedicated custom domain.

### Check API startup in PowerShell

Once the API has been built, run these commands from the EasyWiki folder in one PowerShell window. This checks loopback startup with placeholder credentials. GitHub sign-in requires your real GitHub App credentials on the backend host.

```powershell
$env:EASYWIKI_HOSTED_FRONTEND_URL = 'http://127.0.0.1:4200/'
$env:EASYWIKI_HOSTED_API_URL = 'http://127.0.0.1:3001'
$env:EASYWIKI_HOSTED_PORT = '3001'
$env:EASYWIKI_GITHUB_CLIENT_ID = 'startup-check'
$env:EASYWIKI_GITHUB_CLIENT_SECRET = 'startup-check'
npm.cmd run start:hosted -w @easywiki/api
```

Look for `EasyWiki hosted API listening at http://127.0.0.1:3001`. Press **Ctrl+C** to stop it. To publish EasyWiki, use the real Pages URL and the backend's public HTTPS URL in the backend host's environment. Keep the trailing slash on the Pages URL.

### Run the API on a Render Web Service

In the [Render dashboard](https://dashboard.render.com/), choose **New → Web Service**, connect the GitHub repository containing the EasyWiki code, and pick these settings. A Free instance is enough for a hobby wiki. Render wakes the server on the next request after it has been idle for 15 minutes, and restarting the server ends existing EasyWiki sessions. [Render web services](https://render.com/docs/web-services) · [Free instance limits](https://render.com/docs/free)

| Field | Value |
| --- | --- |
| Name | A name such as `easywiki-api`. |
| Language | **Node**. |
| Branch | `main`. |
| Root Directory | Leave blank. |
| Build Command | `npm ci --include=dev && npm run build:contracts && npm run build -w @easywiki/api` |
| Start Command | `npm run start:hosted:proxy -w @easywiki/api` |
| Instance Type | **Free**. |
| Health Check Path | `/health`, in the service settings. |

Add `EASYWIKI_HOSTED_FRONTEND_URL` with your full Pages URL including the trailing slash, plus `EASYWIKI_GITHUB_CLIENT_ID` and `EASYWIKI_GITHUB_CLIENT_SECRET` from your GitHub App. Render reads `.node-version` to select Node and supplies `PORT` and `RENDER_EXTERNAL_URL` automatically. The start command runs the API on IPv4 loopback and exposes a proxy on Render's assigned port. When the service is **Live**, copy the HTTPS URL shown at the top of its dashboard. Open that URL with `/health` appended to check for `{"status":"ok"}`. [Render environment variables](https://render.com/docs/environment-variables) · [Render health checks](https://render.com/docs/health-checks)

In the GitHub App settings, set the **Redirect URI** to that HTTPS URL plus `/auth/callback`. Use the HTTPS origin alone for the Pages workflow variable in the next section.

## 4. Publish the Angular app

In the **EasyWiki code repository**, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Add the repository variable `EASYWIKI_HOSTED_API_URL` under **Settings → Secrets and variables → Actions → Variables** with the same API HTTPS origin. The workflow publishes that URL as public runtime configuration. Keep the GitHub App secret exclusively on the API host. [GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

From **Actions**, run **Publish EasyWiki to GitHub Pages**. It uses the Pages project base path and deploys the Angular browser build. Open the Pages URL, sign in with GitHub, select `wiki-content`, and open a page with an image. Reload the page URL to confirm that the deep link and session work under the Pages project path.

For a local production-build check, run `npm run build:pages -- --base-href /EasyWiki/`. The output is `apps/web/dist/pages/browser`. The browser test uses this subpath and runs the hosted API against fake GitHub responses. Run `npm run test:pages` with Playwright Chromium installed, or set `EASYWIKI_BROWSER_CHANNEL=chrome` to use installed Chrome.
