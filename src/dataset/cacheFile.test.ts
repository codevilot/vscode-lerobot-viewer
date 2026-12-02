import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ensureCachedFile } from "./cacheFile";

test("interrupted cache downloads are removed and can be retried", async () => {
  const root = await mkdtemp(join(tmpdir(), "lerobot-ssh-"));
  const file = join(root, "episode.mp4");
  try {
    await assert.rejects(ensureCachedFile(file, async (temporary) => {
      await writeFile(temporary, "partial");
      throw new Error("connection closed");
    }), /connection closed/);
    assert.deepEqual(await readdir(root), []);

    let downloads = 0;
    const download = async (temporary: string) => {
      downloads++;
      await writeFile(temporary, "complete");
    };
    await Promise.all([ensureCachedFile(file, download), ensureCachedFile(file, download)]);
    await ensureCachedFile(file, download);
    assert.equal(downloads, 1);
    assert.equal(await readFile(file, "utf8"), "complete");
    assert.deepEqual(await readdir(root), ["episode.mp4"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
