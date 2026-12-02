import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { cleanup, makeTempDataset } from "./__tests__/testFixtures";
import { recoverFileTransactions, withFileTransaction } from "./fileTransaction";

const episode = '{"episode_index":0,"length":8}\n';
const dataFile = "data/chunk-000/episode_000000.parquet";
const originalInfo = '{"total_episodes":1,"total_frames":8}';

for (const stop of ["data", "metadata", "committed"] as const) {
  test(`episode deletion recovers after the extension host exits at ${stop}`, async (t) => {
    const root = await makeTempDataset({
      "meta/info.json": originalInfo,
      "meta/episodes.jsonl": episode,
      [dataFile]: "parquet contents",
    });
    t.after(() => cleanup(root));
    const child = spawnSync(process.execPath, ["--require", "tsx/cjs", "-e", `
      const fs = require("node:fs/promises");
      const [root, stop] = process.argv.slice(1);
      const rename = fs.rename;
      const appendFile = fs.appendFile;
      fs.rename = async (source, destination) => {
        await rename(source, destination);
        if (stop === "data" && source.endsWith(".parquet")) process.exit(77);
        if (stop === "metadata" && destination.endsWith("info.json")) process.exit(77);
      };
      fs.appendFile = async (file, contents) => {
        await appendFile(file, contents);
        if (stop === "committed" && JSON.parse(contents).committed) process.exit(77);
      };
      const { deleteV2Episodes } = require("./src/dataset/deleteEpisode.ts");
      deleteV2Episodes(root, { version: "v2.1", episodes: [{ episodeIndex: 0 }], info: {}, cameraKeys: [] }, [0])
        .catch((error) => { console.error(error); process.exitCode = 1; });
    `, root, stop], { cwd: process.cwd(), encoding: "utf8" });

    assert.equal(child.status, 77, child.stderr);
    await assert.rejects(fs.access(join(root, dataFile)), { code: "ENOENT" });
    await recoverFileTransactions(root);
    await recoverFileTransactions(root);
    assert.deepEqual(await fs.readdir(join(root, ".lerobot-delete-journals")), []);

    const info = await fs.readFile(join(root, "meta/info.json"), "utf8");
    const episodes = await fs.readFile(join(root, "meta/episodes.jsonl"), "utf8");
    if (stop === "committed") {
      assert.equal(JSON.parse(info).total_episodes, 0);
      assert.equal(episodes.trim(), "");
      await assert.rejects(fs.access(join(root, dataFile)), { code: "ENOENT" });
    } else {
      assert.equal(info, originalInfo);
      assert.equal(episodes, episode);
      assert.equal(await fs.readFile(join(root, dataFile), "utf8"), "parquet contents");
    }
  });
}

test("opening a symlink alias waits for a live deletion of the same dataset", async (t) => {
  const root = await makeTempDataset({ [dataFile]: "parquet contents" });
  const alias = `${root}-alias`;
  t.after(async () => {
    await fs.rm(alias, { force: true });
    await cleanup(root);
  });
  await fs.symlink(root, alias, "junction");
  let staged!: () => void;
  let resume!: () => void;
  const started = new Promise<void>((resolve) => { staged = resolve; });
  const gate = new Promise<void>((resolve) => { resume = resolve; });
  const deletion = withFileTransaction(root, async (transaction) => {
    await transaction.remove(join(root, dataFile));
    staged();
    await gate;
  });
  await started;
  const reopened = recoverFileTransactions(alias);
  try {
    const finished = await Promise.race([
      reopened.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
    ]);
    assert.equal(finished, false, "alias recovery must wait for the live transaction");
  } finally {
    resume();
    await deletion;
    await reopened;
  }
  await assert.rejects(fs.access(join(root, dataFile)), { code: "ENOENT" });
});
