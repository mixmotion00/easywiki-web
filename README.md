# EasyWiki

EasyWiki is a local workspace for independent Markdown wikis. The source checkout includes an editable EasyWiki Guide. Each wiki is a directory containing its navigation, pages and images.

EasyWiki also has a read-only GitHub Pages build that opens private content repositories after GitHub sign-in. See [GitHub Pages setup](docs/GITHUB_HOSTING.md).

## Run locally

Use Node 24 LTS and npm 11. This workspace was verified with Node 24.12.0 and npm 11.6.2 on macOS arm64. [Angular version compatibility](https://angular.dev/reference/versions)

On a new machine, follow [Check Node on the build machine](#check-node-on-the-build-machine) before installing dependencies.

```sh
npm ci
npm run dev
```

Open [http://localhost:4200](http://localhost:4200). The dev command starts Angular and the Fastify API on port 3000. Press Ctrl+C in that terminal to stop both. Run `npm test` for API tests and `npm run build` to build shared contracts, the API and the Angular frontend under their respective `dist/` directories.

Run `npm run test:browser` with ports 4200 and 3000 free. Playwright uses installed Google Chrome on macOS when available. Set `EASYWIKI_BROWSER_CHANNEL=chrome` to use installed Chrome on other platforms, or run `npx playwright install chromium` before the first browser test. Both test commands use temporary content fixtures.

## Build and share an offline ZIP

If you already have a ZIP for the destination machine, copy it there and follow [Run the shared ZIP](#run-the-shared-zip). The ZIP includes Node and the app's runtime dependencies. If you have the source checkout, use the steps below to make a new ZIP.

### Check Node on the build machine

From the project folder, run:

```sh
node --version
npm --version
```

Use Node 24 LTS and npm 11. The project pins Node 24.12.0 in `.node-version`. If you see Node 22, install or activate Node 24 and check the versions again. On Windows, you can use the portable runtime below. If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`.

### Use portable Node 24 in Windows PowerShell

Run this once from the project folder. It downloads the official Node ZIP for the version in `.node-version`, verifies its SHA-256 checksum, and extracts it under `.npm-cache`. Use `$arch = 'arm64'` on a Windows ARM64 build machine.

```powershell
$arch = 'x64'
$nodeVersion = (Get-Content -LiteralPath '.node-version' -Raw).Trim()
$runtime = "node-v$nodeVersion-win-$arch"
$toolDir = Join-Path $PWD.Path ".npm-cache/offline-node-$nodeVersion"
$archive = Join-Path $toolDir "$runtime.zip"
$checksums = Join-Path $toolDir 'SHASUMS256.txt'
$origin = "https://nodejs.org/dist/v$nodeVersion"
New-Item -ItemType Directory -Path $toolDir -Force | Out-Null

curl.exe --fail --silent --show-error --location --output $checksums "$origin/SHASUMS256.txt"
if ($LASTEXITCODE -ne 0) { throw 'Could not download the Node checksums.' }
curl.exe --fail --silent --show-error --location --output $archive "$origin/$runtime.zip"
if ($LASTEXITCODE -ne 0) { throw 'Could not download the Node ZIP.' }

$archiveName = [regex]::Escape("$runtime.zip")
$entry = Select-String -LiteralPath $checksums -Pattern "^[a-f0-9]{64}\s+$archiveName$"
$actualHash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
if (!$entry -or $actualHash -ne ($entry.Line -split '\s+')[0]) {
    throw 'Node ZIP checksum verification failed.'
}

tar.exe -xf $archive -C $toolDir
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the Node ZIP.' }
```

Run this from the project folder in each PowerShell session you use to build. Set `$arch` to the same value you used for the download. This puts the portable Node first on `PATH` for that session.

```powershell
$arch = 'x64'
$nodeVersion = (Get-Content -LiteralPath '.node-version' -Raw).Trim()
$nodeBin = Join-Path $PWD.Path ".npm-cache/offline-node-$nodeVersion/node-v$nodeVersion-win-$arch"
$env:Path = "$nodeBin;$env:Path"
node --version
npm.cmd --version
```

With Node 24 and npm 11 active, install and package from that same PowerShell session.

```powershell
npm.cmd ci
npm.cmd run package:offline
```

### Build for the destination machine

To build a ZIP for the machine you're working on, run these commands from the project folder. The packaging script builds the browser app and API, then bundles Node and the production API dependencies pinned in the npm lockfile.

```sh
npm ci
npm run package:offline
```

To build for another machine, choose its OS and processor from the table and pass that target after `--`. For example, after running `npm ci`, build for a Windows x64 destination with:

```sh
npm run package:offline -- win32-x64
```

Use `npm run package:offline -- all` to build all six targets.

| Recipient | Target |
| --- | --- |
| Mac with Apple Silicon | `darwin-arm64` |
| Mac with Intel | `darwin-x64` |
| Windows with Intel or AMD | `win32-x64` |
| Windows on ARM64 | `win32-arm64` |
| Linux with Intel or AMD | `linux-x64` |
| Linux on ARM64 | `linux-arm64` |

You can build any target from the same checkout. Linux packages target glibc distributions such as Ubuntu and Debian. Packaging can download official Node binaries and npm dependencies. macOS and Linux builders use `zip` and `tar`, plus `unzip` for Windows runtimes. Windows builders use Windows' built-in `tar.exe`.

On success, look for `Created dist/releases/EasyWiki-<version>-<target>.zip` in the terminal. Run `npm version patch --no-git-tag-version` before packaging when you want to increment the version in the filenames.

### Run the shared ZIP

1. Extract the whole ZIP on the recipient's machine. Open **Start EasyWiki.command** on macOS or **Start EasyWiki.cmd** on Windows. On Linux, open a terminal inside the extracted directory and run `./start-easywiki.sh`.
2. Use the browser window that opens, or go to [http://127.0.0.1:3210](http://127.0.0.1:3210). The recipient only needs a browser and can run the app offline. Keep the launcher window open while using EasyWiki and press Ctrl+C there to stop it.
3. Choose **Create Wiki Project** to initialize an empty folder, or **Browse Project** to open a folder containing a valid `wiki.json`. EasyWiki reads and saves pages directly in the selected folder. Share the whole wiki folder separately from the app ZIP.
4. To upgrade, press Ctrl+C in the old app's launcher window, extract the new ZIP to a fresh folder, and run its launcher. Refresh the browser tab. Use **Browse Project** in the top bar to reopen the same wiki folder.

If your archive extractor drops executable permissions, run `chmod +x runtime/node "Start EasyWiki.command"` on macOS or `chmod +x runtime/node start-easywiki.sh` on Linux from the extracted directory. The package launchers also honor an absolute `EASYWIKI_CONTENT_ROOT` supplied in the environment.

The folder chooser uses the desktop session where EasyWiki runs. On Linux it uses Zenity or KDialog. The dashboard also discovers wikis in the configured content directory, which defaults to `EasyWiki/content` in your home folder for ZIP releases.

### Change the local port

Stop EasyWiki and open `easywiki.config.json` beside the launcher. Change the port to an available number, save the file, and restart the launcher.

```json
{
  "port": 4321
}
```

The launcher prints the address, for example `http://127.0.0.1:4321`. The default is `3210`. If you upgrade by extracting a new ZIP, copy your config file into the new folder to keep the port. Drafts and theme settings are stored by browser origin, so a different port has its own browser settings. This setting applies to ZIP releases. The development server still uses ports 4200 and 3000.

Internet hosting would use a separate setup with HTTPS, authentication, and hosted project storage. The ZIP launcher listens on IPv4 loopback and its folder actions use the local desktop.

## Use your wikis

Choose **Markdown Guide** beside the EasyWiki logo to open the built-in guide in a new tab. It works offline without a wiki project. Switch between **Rendered** and **Markdown source** to see how the examples are written.

1. Choose **Create Wiki Project** on the dashboard and select an empty folder. Hidden files count as contents. EasyWiki uses the folder name as the project title. Use **Browse Project** in the top bar to open an existing wiki or switch projects while reading or editing.
2. Open the wiki. Add a chapter and then add a page. Slugs are unique per wiki for pages and chapters. The sidebar lists all chapters and pages in their saved order.
3. Choose **Edit**, write Markdown and switch to **Preview** to see the result. Choose **Save changes** to write it to disk. **Read** always shows the saved page. **Cancel** discards the draft after confirmation.
4. Use **Add image**, paste a clipboard image or drop images on the editor. EasyWiki inserts Markdown at the cursor and shows the image in **Preview** before it is saved. Supported uploads are PNG, JPEG, WebP and GIF, up to 5 MiB each. Change the text between the brackets in the Markdown reference to describe the image.
5. To remove a saved image, remove its Markdown reference and choose **Save changes**. Confirm the listed files to save the page and delete those files from the wiki. EasyWiki keeps images still referenced by a saved page.
6. Choose **Open Project Folder** from a loaded wiki to open its folder in Finder, File Explorer or your Linux desktop file manager.

Use the [AI note format](docs/NOTE_FORMAT.md) for a copy-paste prompt that generates Markdown ready for EasyWiki.

Text drafts stay in this browser after reload. Pending image files stay in memory until you leave the page. After resuming a draft, reattach missing files and remove their old references before saving. Uploaded images already referenced by the draft are reused on retry. A save that stops after uploading an image can leave an unreferenced file under `assets/images/`.

If the page changed since you started editing, choose **Load saved version**, compare it with the retained draft in **Edit** or **Preview**, and choose **Use current revision** when your changes are ready to save against that version.

## Find and back up the files

The development data directory is [content](content/). ZIP releases use `EasyWiki/content` in your home directory. To use a different directory in either mode, set `EASYWIKI_CONTENT_ROOT` to an absolute path before starting EasyWiki.

```sh
EASYWIKI_CONTENT_ROOT="$PWD/content" npm run dev
```

Stop EasyWiki and copy the whole wiki folder to make a backup or move it. Use **Browse Project** to reopen it after a move or app restart. Automatic discovery in the configured content directory matches folders to their manifest IDs. To create a manifest manually, follow a sample manifest and list Markdown paths relative to the wiki root. Links and image paths in Markdown are relative to the page, so they travel with the wiki.

## Optional Docker Compose

With Docker Desktop running, use Docker Compose from this directory.

```sh
docker compose up
docker compose down
```

Open [http://localhost:4200](http://localhost:4200). The container runs both Node processes. The API listens on loopback inside the container, and Docker publishes the Angular port on host loopback. The image supports ARM64 through the standard Node image. Compose mounts the same `content/` directory as native development and keeps Linux dependencies in a Docker volume. The first start downloads the image and dependencies.

## Troubleshooting

- **Packaging exits before creating a ZIP** — Run `node --version` in the packaging terminal. If it shows Node 22, activate Node 24 in that terminal and retry.
- **Windows `EPERM` removing `esbuild.exe`** — Stop the EasyWiki dev server with Ctrl+C in its terminal so Windows can release the file, then rerun `npm.cmd ci`.
- **Port in use** — Stop the other app using port 4200 or 3000 before starting EasyWiki. Open the app at localhost consistently to keep using the same browser drafts and theme settings.
- **Old screen after upgrading** — The old launcher can still serve the older UI at port 3210. Stop it with Ctrl+C, run the launcher from the new ZIP's folder, and refresh the browser.
- **Local API unavailable** — Check both dev processes and the API log. Reload the dashboard or choose **Try again** after the API starts.
- **Wiki missing** — For **Browse Project**, select the folder that directly contains a version 1 `wiki.json`. For automatic discovery, check that the folder name and manifest ID agree. Use ordinary directories and files inside the wiki.
- **Page file was created but its manifest update failed** — Make a backup. Add the reported Markdown path to the appropriate chapter in `wiki.json`, or move the unpublished file out of the way and retry.
- **Docker stalls at Starting on macOS** — Check whether Docker Desktop can bind-mount the checkout directory. Native npm works directly from Documents. For Compose, use a checkout in a directory Docker Desktop can share.
- **Docker exits during setup** — Check `docker compose logs workspace` for registry or dependency errors. Use the native npm path while resolving Docker issues.

See the [architecture notes](docs/ARCHITECTURE.md), the [plugin authoring guide](docs/PLUGIN_GUIDE.md) to add a compiled visual block, and the [implementation status](docs/IMPLEMENTATION_STATUS.md) for verification results.
