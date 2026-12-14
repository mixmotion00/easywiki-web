import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, chmod, copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const releaseDir = join(project, 'dist', 'releases');
const npm = process.env.npm_execpath;
const supported = [
  'darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64', 'linux-arm64', 'linux-x64',
];
const native = `${process.platform}-${process.arch}`;
const requested = process.argv[2] ?? native;

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Could not download ${url} (HTTP ${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

async function copyRuntime(staging, runtime, target, executable) {
  const license = process.platform === 'win32'
    ? join(dirname(process.execPath), 'LICENSE')
    : join(dirname(process.execPath), '..', 'LICENSE');
  const locallyInstalled = target === native && await access(license).then(() => true, () => false);
  if (locallyInstalled) {
    await copyFile(process.execPath, join(runtime, executable));
    await copyFile(license, join(runtime, 'LICENSE'));
    return;
  }

  const windows = target.startsWith('win32-');
  const folder = `node-${process.version}-${target.replace(/^win32-/, 'win-')}`;
  const archive = `${folder}.${windows ? 'zip' : 'tar.gz'}`;
  const origin = `https://nodejs.org/dist/${process.version}/`;
  const checksums = (await download(origin + 'SHASUMS256.txt')).toString('utf8');
  const expected = checksums.split('\n').map(line => line.trim().split(/\s+/))
    .find(([, name]) => name === archive)?.[0];
  const bytes = await download(origin + archive);
  if (createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error(`Node.js checksum verification failed for ${archive}`);
  }

  const archivePath = join(staging, archive);
  await writeFile(archivePath, bytes);
  const binaryPath = windows ? executable : `bin/${executable}`;
  const entries = [`${folder}/${binaryPath}`, `${folder}/LICENSE`];
  if (windows && process.platform !== 'win32') {
    run('unzip', ['-q', archivePath, ...entries], staging);
  } else {
    run('tar', ['-xf', archivePath, ...entries], staging);
  }
  await copyFile(join(staging, folder, binaryPath), join(runtime, executable));
  await copyFile(join(staging, folder, 'LICENSE'), join(runtime, 'LICENSE'));
}

async function packageTarget(target, version) {
  const [platform, arch] = target.split('-');
  const windows = platform === 'win32';
  const name = `EasyWiki-${version}-${target}`;
  const staging = await mkdtemp(join(releaseDir, '.package-'));
  try {
    const install = join(staging, 'install');
    for (const file of ['package.json', 'package-lock.json', 'apps/api/package.json',
      'apps/web/package.json', 'packages/contracts/package.json']) {
      await mkdir(dirname(join(install, file)), { recursive: true });
      await copyFile(join(project, file), join(install, file));
    }
    const npmArgs = ['ci', '--workspace=@easywiki/api', '--workspace=@easywiki/contracts',
      '--omit=dev', '--include=optional', '--ignore-scripts', '--no-audit', '--no-fund',
      `--os=${platform}`, `--cpu=${arch}`];
    if (platform === 'linux') npmArgs.push('--libc=glibc');
    run(process.execPath, [npm, ...npmArgs], install);

    const modules = join(install, 'node_modules');
    await access(join(modules, '@img', `sharp-${target}`, 'package.json'));
    if (!windows) await access(join(modules, '@img', `sharp-libvips-${target}`, 'package.json'));
    await rm(join(modules, '.bin'), { recursive: true, force: true });
    await rm(join(modules, '.package-lock.json'), { force: true });
    await rm(join(modules, '@easywiki'), { recursive: true, force: true });
    const contracts = join(modules, '@easywiki', 'contracts');
    await mkdir(contracts, { recursive: true });
    await copyFile(join(project, 'packages/contracts/package.json'), join(contracts, 'package.json'));
    await cp(join(project, 'packages/contracts/dist'), join(contracts, 'dist'), { recursive: true });

    const bundle = join(staging, name);
    const runtime = join(bundle, 'runtime');
    await mkdir(runtime, { recursive: true });
    const executable = windows ? 'node.exe' : 'node';
    await copyRuntime(staging, runtime, target, executable);
    if (!windows && process.platform !== 'win32') await chmod(join(runtime, executable), 0o755);
    await rename(modules, join(bundle, 'node_modules'));
    await cp(join(project, 'apps/api/dist'), join(bundle, 'apps/api/dist'), { recursive: true });
    await copyFile(join(project, 'apps/api/package.json'), join(bundle, 'apps/api/package.json'));
    await cp(join(project, 'apps/web/dist'), join(bundle, 'apps/web/dist'), { recursive: true });

    const launcher = windows ? 'Start EasyWiki.cmd' : platform === 'darwin' ? 'Start EasyWiki.command' : 'start-easywiki.sh';
    const launch = windows
      ? '@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0apps\\api\\dist\\main.js" --packaged %*\r\nif errorlevel 1 pause\r\n'
      : '#!/bin/sh\nset -eu\napp_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec "$app_dir/runtime/node" "$app_dir/apps/api/dist/main.js" --packaged "$@"\n';
    await writeFile(join(bundle, launcher), launch, { mode: 0o755 });
    await writeFile(join(bundle, 'easywiki.config.json'), '{\n  "port": 3210\n}\n');
    await writeFile(join(bundle, 'START-HERE.txt'), [
      `Run ${launcher}. If the browser does not open automatically, use the address printed in the launcher window.`,
      'To change the default port (3210), edit easywiki.config.json and restart EasyWiki.',
      'The Markdown Guide in the top bar is available offline.',
      'Keep the launcher window open while using EasyWiki. Press Ctrl+C to stop.',
      'On macOS or Linux, run chmod +x on the launcher and runtime/node if your extractor drops executable permissions.',
      'Choose Create Wiki Project and select an empty folder, or Browse Project and select a folder with wiki.json.',
      'EasyWiki saves changes directly in the selected folder. Browse to it again after restarting or upgrading.',
      'On Linux, the folder chooser uses Zenity or KDialog from your desktop.',
      '',
    ].join('\n'));

    const zip = `${name}.zip`;
    const args = process.platform === 'win32' ? ['-a', '-cf', zip, name] : ['-q', '-r', zip, name];
    run(process.platform === 'win32' ? 'tar' : 'zip', args, staging);
    await rename(join(staging, zip), join(releaseDir, zip));
    console.log(`Created dist/releases/${zip}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

try {
  if (!npm || process.versions.node.split('.')[0] !== '24') {
    throw new Error('Run npm run package:offline with Node 24 LTS and npm 11.');
  }
  if (process.argv.length > 3 || (requested !== 'all' && !supported.includes(requested))) {
    throw new Error(`Choose all or one of: ${supported.join(', ')}`);
  }
  const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
  run(process.execPath, [npm, 'run', 'build'], project);
  await mkdir(releaseDir, { recursive: true });
  for (const target of requested === 'all' ? supported : [requested]) {
    await packageTarget(target, version);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
