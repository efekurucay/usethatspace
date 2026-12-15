import { chmodSync, linkSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

export async function backupWorkspace(source: string, destination: string) {
  const target = resolve(destination);
  const folder = mkdtempSync(join(dirname(target), '.uts-backup-'));
  const staging = join(folder, 'snapshot.sqlite');
  try {
    const live = new DatabaseSync(resolve(source), { readOnly: true });
    try {
      live.exec('SELECT id, head FROM artifacts LIMIT 1');
      await backup(live, staging);
    } finally {
      live.close();
    }
    chmodSync(staging, 0o600);
    const snapshot = new DatabaseSync(staging, { readOnly: true });
    try {
      if (
        snapshot.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' ||
        snapshot.prepare('PRAGMA foreign_key_check').get()
      ) {
        throw new Error('Snapshot failed SQLite validation');
      }
    } finally {
      snapshot.close();
    }
    // Publish a complete snapshot with no check-then-replace window at the destination.
    linkSync(staging, target);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  if (process.argv.length !== 3 || !process.argv[2]) {
    console.error('Usage: node dist/backup.js <destination>');
    process.exitCode = 2;
  } else {
    try {
      await backupWorkspace(process.env.UTS_DB ?? 'data/workspace.sqlite', process.argv[2]);
      console.log('Workspace backup complete.');
    } catch (err) {
      console.error('Backup failed.', err instanceof Error ? err.message : 'Unknown error');
      process.exitCode = 1;
    }
  }
}
