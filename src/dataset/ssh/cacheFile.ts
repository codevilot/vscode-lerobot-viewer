import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { dirname } from "node:path";

type Download = (destination: string) => Promise<unknown>;
const downloads = new Map<string, Promise<void>>();

export async function downloadAtomically(destination: string, download: Download): Promise<void> {
  const temporary = `${destination}.${randomUUID()}.partial`;
  await fs.mkdir(dirname(destination), { recursive: true });
  try {
    await download(temporary);
    await fs.rename(temporary, destination);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

export async function ensureCachedFile(destination: string, download: Download): Promise<void> {
  const active = downloads.get(destination);
  if (active) return active;

  const pending = (async () => {
    try {
      await fs.access(destination);
    } catch {
      await downloadAtomically(destination, download);
    }
  })();
  downloads.set(destination, pending);
  try {
    await pending;
  } finally {
    downloads.delete(destination);
  }
}
