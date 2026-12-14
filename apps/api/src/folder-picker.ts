import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { ProjectMode } from '@easywiki/contracts';
import { ApiError, hasCode } from './errors.js';

const run = promisify(execFile);
const windowsPicker = `
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = $env:EASYWIKI_PICKER_TITLE
  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Write($dialog.SelectedPath)
  }
  $dialog.Dispose()
`;

export async function openProjectFolder(folder: string): Promise<void> {
  try {
    if (process.platform === 'win32') {
      await new Promise<void>((resolve, reject) => {
        const explorer = spawn('explorer.exe', [folder], { stdio: 'ignore' });
        explorer.once('error', reject);
        explorer.once('spawn', () => {
          explorer.unref();
          resolve();
        });
      });
    } else {
      await run(process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open', [folder]);
    }
  } catch (error) {
    throw new ApiError(503, 'file_explorer_failed', 'The file explorer could not open. Check that EasyWiki is running in your desktop session.', { cause: error });
  }
}

export async function pickProjectFolder(mode: ProjectMode): Promise<string | null> {
  const title = mode === 'create' ? 'Choose an empty folder for the new wiki' : 'Choose a wiki project folder containing wiki.json';
  const options = { encoding: 'utf8' as const, maxBuffer: 32 * 1024 };
  try {
    if (process.platform === 'darwin') {
      const script = `try
        POSIX path of (choose folder with prompt "${title}")
      on error number -128
        return ""
      end try`;
      const { stdout } = await run('/usr/bin/osascript', ['-e', script], options);
      return stdout.replace(/\n$/, '') || null;
    }
    if (process.platform === 'win32') {
      const { stdout } = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', windowsPicker], {
        ...options, windowsHide: true, env: { ...process.env, EASYWIKI_PICKER_TITLE: title },
      });
      return stdout || null;
    }
    if (process.platform === 'linux' && (process.env['DISPLAY'] || process.env['WAYLAND_DISPLAY'])) {
      for (const [tool, args] of [
        ['zenity', ['--file-selection', '--directory', `--title=${title}`]],
        ['kdialog', ['--getexistingdirectory', '.', '--title', title]],
      ] as const) {
        try {
          const { stdout } = await run(tool, args, options);
          return stdout.replace(/\n$/, '') || null;
        } catch (error) {
          if (hasCode(error, 'ENOENT')) continue;
          if (error instanceof Error && 'code' in error && error.code === 1 &&
              'stderr' in error && typeof error.stderr === 'string' && !error.stderr.trim()) return null;
          throw error;
        }
      }
    }
  } catch (error) {
    throw new ApiError(503, 'folder_picker_failed', 'The system folder chooser could not open. Check that EasyWiki is running in your desktop session.', { cause: error });
  }
  throw new ApiError(503, 'folder_picker_unavailable', 'The folder chooser needs a desktop session. On Linux, install Zenity or KDialog and try again.');
}
