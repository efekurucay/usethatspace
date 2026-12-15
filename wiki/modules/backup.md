# Backup and recovery

## Create a snapshot

Run the compiled [backup command](../../src/backup.ts) as the service account with access to the same local database volume. Set `UTS_DB` to the service's database file. Its default is `data/workspace.sqlite` relative to the current working directory. Choose a new filename in an existing private directory outside the web root.

```sh
UTS_DB=/srv/uts/data/workspace.sqlite node dist/backup.js /srv/uts/snapshots/workspace-2026-12-15.sqlite
```

The service can keep running. The command opens the source read-only and uses [SQLite online backup](https://www.sqlite.org/backup.html) to produce a consistent copy. Writes on another connection can restart copying, so prefer a quiet interval for a busy workspace.

The command stages the snapshot in the destination directory, requests mode 0600 and checks SQLite structure and foreign keys. A hard link publishes the completed file in a single operation that refuses to replace an existing path. Use a local filesystem supporting hard links. On Windows, restrict the directory and its inherited permissions to the service account. A failed command exits nonzero. Inspect the failure before retrying. A terminated process can leave a private `.uts-backup-*` directory. Treat its contents as incomplete.

A snapshot includes historical files, comments, search entries, password hashes and sharing grants. Store it encrypted and limit who can read it. Keep an independent copy on a separate volume. Back up service configuration and credentials separately. Neither the browser sessions in memory nor service environment variables are reconstructed from this file.

## Recover safely

1. Stop the service and disable public access, including reverse proxy routes. Preserve the current database and associated journals together for rollback.
2. Use the snapshot as the source for the same command, targeting a fresh file in a private directory. Avoid a path with SQLite journal or WAL files left by another database.

   ```sh
   UTS_DB=/srv/uts/snapshots/workspace-2026-12-15.sqlite node dist/backup.js /srv/uts/data/restored.sqlite
   ```

3. Point `UTS_DB` at the restored file. Start one service with the corresponding application version and private access only. Inspect an artifact, its history and comments. Confirm that search finds its latest title.
4. Review every share, including grants on archived work. Restoring a snapshot can re-enable a link revoked after the snapshot or change which revision a link points to. Revoke unwanted links before allowing public traffic. Verify expiry against the host clock.
5. Reopen access after verification. To roll back, stop the service and point it at the preserved workspace.

## Verification

Run `node --import tsx --test tests/backup.test.ts`. The [suite](../../tests/backup.test.ts) exercises the CLI with an open source connection, verifies the independently restored data and Unix permissions, and covers competing backups, destination collisions, missing sources and foreign-key failures. A successful integrity check alone cannot confirm that the selected snapshot contains the desired work. Rehearse a private restore periodically.
