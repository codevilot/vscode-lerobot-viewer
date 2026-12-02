import * as fs from "node:fs/promises";
import { resolve } from "node:path";
import {
  commitFileJournal, createFileJournal, finishFileJournal, isMissing, journalBackup, recoverFileJournals,
} from "./fileTransactionJournal";

interface FileTransaction {
  replace(file: string, content: string): Promise<void>;
  remove(file: string): Promise<boolean>;
}

const active = new Map<string, Promise<unknown>>();
const recovering = new Map<string, Promise<void>>();

export async function recoverFileTransactions(root: string): Promise<void> {
  const key = await fs.realpath(root);
  await active.get(key)?.catch(() => {});
  const existing = recovering.get(key);
  if (existing) return existing;

  const operation = recoverFileJournals(key);
  recovering.set(key, operation);
  try {
    await operation;
  } finally {
    recovering.delete(key);
  }
}

export async function withFileTransaction<T>(
  root: string,
  apply: (transaction: FileTransaction) => Promise<T>,
): Promise<T> {
  const requestedRoot = resolve(root);
  const key = await fs.realpath(requestedRoot);
  const previous = active.get(key);
  const operation = (async () => {
    await previous?.catch(() => {});
    await recovering.get(key);
    return applyTransaction(requestedRoot, apply);
  })();
  active.set(key, operation);
  try {
    return await operation;
  } finally {
    if (active.get(key) === operation) active.delete(key);
  }
}

async function applyTransaction<T>(
  root: string,
  apply: (transaction: FileTransaction) => Promise<T>,
): Promise<T> {
  const journal = await createFileJournal(root);
  let result: T;
  try {
    // Publish this operation before checking for a competing extension host.
    await recoverFileJournals(root, journal.file);
    result = await apply({
      async replace(file, content) {
        const backup = await journalBackup(journal, file);
        const copy = `${backup}.copy`;
        const updated = `${backup}.new`;
        // Recovery must only see a complete backup if the host exits during copy.
        await fs.copyFile(file, copy);
        await fs.rename(copy, backup);
        await fs.writeFile(updated, content, { mode: (await fs.stat(file)).mode });
        await fs.rename(updated, file);
      },
      async remove(file) {
        try {
          const stat = await fs.lstat(file);
          if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error(`Expected an episode file at ${file}.`);
          const backup = await journalBackup(journal, file);
          await fs.rename(file, backup);
          return true;
        } catch (error) {
          if (isMissing(error)) return false;
          throw error;
        }
      },
    });
    await commitFileJournal(journal);
  } catch (error) {
    try {
      await finishFileJournal(journal);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], `Episode deletion rollback failed. Recovery journal: ${journal.file}`);
    }
    throw error;
  }

  await finishFileJournal(journal).catch((error: unknown) => {
    console.warn(`Could not clean completed episode deletion ${journal.file}:`, error);
  });
  return result;
}
