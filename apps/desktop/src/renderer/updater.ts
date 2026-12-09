import { check } from '@tauri-apps/plugin-updater';
import { api } from './ipc';

/**
 * Ask GitHub whether a newer release exists, and offer to install it.
 *
 * Tauri v2 does not poll on its own, so this runs once on mount. Installs owned
 * by a package manager skip it (see app_updater_supported). Every failure is
 * swallowed: offline, rate-limited or ahead of the latest release are all normal.
 */
export async function checkForUpdate(): Promise<void> {
  try {
    if (!(await api.app.updaterSupported())) return;

    const update = await check();
    if (!update) return;

    const accepted = window.confirm(
      `Cord ${update.version} is available — you are on ${update.currentVersion}.\n\n` +
        'Installing will close Cord. Your notes are on disk and are not touched by an update.',
    );
    if (!accepted) return;

    await update.downloadAndInstall();
  } catch (err) {
    console.error('[updater] check failed:', err);
  }
}
