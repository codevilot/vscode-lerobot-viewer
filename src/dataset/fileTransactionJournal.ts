import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";

const JOURNAL_DIRECTORY = ".lerobot-delete-journals";
const JOURNAL_NAME = /^[a-f0-9-]{36}\.jsonl$/;

export interface FileJournal {
  file: string;
  root: string;
  owner: number;
  paths: string[];
  committed: boolean;
}

export async function createFileJournal(root: string): Promise<FileJournal> {
  const directory = join(root, JOURNAL_DIRECTORY);
  await fs.mkdir(directory, { recursive: true });
  const file = join(directory, `${randomUUID()}.jsonl`);
  await fs.writeFile(file, `${JSON.stringify({ owner: process.pid })}\n`, { flag: "wx" });
  return { file, root, owner: process.pid, paths: [], committed: false };
}

export async function journalBackup(journal: FileJournal, target: string): Promise<string> {
  const path = relative(journal.root, target);
  if (!isDatasetPath(path)) throw new Error(`Episode file is outside the dataset: ${target}`);
  await fs.appendFile(journal.file, `${JSON.stringify({ path })}\n`);
  const backup = backupPath(journal, target, journal.paths.length);
  journal.paths.push(path);
  await fs.mkdir(dirname(backup), { recursive: true });
  return backup;
}

export async function commitFileJournal(journal: FileJournal): Promise<void> {
  await fs.appendFile(journal.file, '{"committed":true}\n');
  journal.committed = true;
}

export async function recoverFileJournals(root: string, current?: string): Promise<void> {
  const directory = join(root, JOURNAL_DIRECTORY);
  const files = await fs.readdir(directory).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  for (const name of files) {
    if (!JOURNAL_NAME.test(name)) continue;
    const file = join(directory, name);
    if (file === current) continue;
    const journal = await readFileJournal(root, file);
    if (!journal) continue;
    if (journal.owner !== process.pid && processIsRunning(journal.owner)) {
      throw new Error("An episode deletion is still running in another extension host.");
    }
    await finishFileJournal(journal);
  }
}

async function readFileJournal(root: string, file: string): Promise<FileJournal | undefined> {
  const contents = await fs.readFile(file, "utf8").catch((error: unknown) => {
    if (isMissing(error)) return "";
    throw error;
  });
  // A process can stop during an append. Only complete lines can have
  // authorized a corresponding file operation.
  const lines = contents.split("\n");
  lines.pop();
  const records = lines.map((line) => JSON.parse(line));
  const [header, ...actions] = records;
  if (!header) return;
  if (!Number.isInteger(header.owner) || header.owner <= 0) throw new Error(`Invalid deletion journal: ${file}`);

  const journal: FileJournal = { root, file, owner: header.owner, paths: [], committed: false };
  for (const action of actions) {
    if (journal.committed) throw new Error(`Invalid deletion journal: ${file}`);
    if (action.committed === true) {
      journal.committed = true;
    } else if (typeof action.path === "string" && isDatasetPath(action.path)) {
      journal.paths.push(action.path);
    } else {
      throw new Error(`Invalid deletion journal: ${file}`);
    }
  }
  return journal;
}

export async function finishFileJournal(journal: FileJournal): Promise<void> {
  const moves = journal.paths.map((path, index) => {
    const target = join(journal.root, path);
    return { target, backup: backupPath(journal, target, index) };
  });
  if (!journal.committed) {
    const errors: unknown[] = [];
    for (const { backup, target } of moves.slice().reverse()) {
      try {
        const exists = await fs.lstat(backup).then(() => true, (error: unknown) => {
          if (isMissing(error)) return false;
          throw error;
        });
        if (exists) {
          await fs.rename(backup, target).catch(async (error: unknown) => {
            if (!isMissing(error)) throw error;
            // Another host may have completed the same recovery first.
            await fs.lstat(target);
          });
        }
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, `Could not restore episode files from ${journal.file}.`);
  }
  const stagingDirs = new Set(moves.map(({ backup }) => dirname(backup)));
  await Promise.all([...stagingDirs].map((directory) => fs.rm(directory, { recursive: true, force: true })));
  await fs.rm(journal.file, { force: true });
}

function backupPath(journal: FileJournal, target: string, index: number): string {
  return join(dirname(target), `.lerobot-delete-${basename(journal.file, ".jsonl")}`, String(index));
}

function isDatasetPath(path: string): boolean {
  return !!path && !isAbsolute(path) &&
    !path.split(/[\\/]/).some((part) => part === "." || part === ".." || part.startsWith(".lerobot-delete-"));
}

function processIsRunning(owner: number): boolean {
  try {
    process.kill(owner, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}
