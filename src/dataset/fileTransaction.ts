import * as fs from "node:fs/promises";
import { dirname, join } from "node:path";

interface FileTransaction {
  replace(file: string, content: string): Promise<void>;
  remove(file: string): Promise<boolean>;
}

export async function withFileTransaction<T>(
  apply: (transaction: FileTransaction) => Promise<T>,
): Promise<T> {
  const stagingDirs = new Map<string, string>();
  const undo: Array<() => Promise<void>> = [];
  const nextBackup = async (file: string) => {
    const directory = dirname(file);
    let staging = stagingDirs.get(directory);
    if (!staging) {
      staging = await fs.mkdtemp(join(directory, ".lerobot-delete-"));
      stagingDirs.set(directory, staging);
    }
    return join(staging, String(undo.length));
  };
  let keepBackup = false;

  try {
    return await apply({
      async replace(file, content) {
        const backup = await nextBackup(file);
        const updated = `${backup}.new`;
        await fs.copyFile(file, backup);
        await fs.writeFile(updated, content, { mode: (await fs.stat(file)).mode });
        await fs.rename(updated, file);
        undo.push(() => fs.rename(backup, file));
      },
      async remove(file) {
        let backup: string;
        try {
          const stat = await fs.lstat(file);
          if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error(`Expected an episode file at ${file}.`);
          backup = await nextBackup(file);
          await fs.rename(file, backup);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
          throw error;
        }
        undo.push(() => fs.rename(backup, file));
        return true;
      },
    });
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const restore of undo.reverse()) {
      try {
        await restore();
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) {
      keepBackup = true;
      throw new AggregateError([error, ...rollbackErrors], `Episode deletion rollback failed. Backups remain at ${[...stagingDirs.values()].join(", ")}.`);
    }
    throw error;
  } finally {
    if (!keepBackup) {
      await Promise.all([...stagingDirs.values()].map((staging) =>
        fs.rm(staging, { recursive: true, force: true }).catch((error) => {
          console.warn(`Could not clean the episode deletion staging directory ${staging}:`, error);
        }),
      ));
    }
  }
}
