import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import Module, { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import type { ExtensionContext } from "vscode";
import { cleanup, makeTempDataset } from "./__tests__/testFixtures";
import type { DatasetService as DatasetServiceType } from "./datasetService";

for (const action of ["rename", "delete"] as const) {
  test(`task ${action} rolls back both metadata files if the episode write fails`, async (t) => {
    const version = action === "rename" ? "v2.0" : "v2.1";
    const oldTasks = '{"task_index":0,"task":"pick"}\n';
    const oldEpisodes = '{"episode_index":0,"length":1,"tasks":["pick"]}\n';
    const root = await makeTempDataset({
      "meta/info.json": JSON.stringify({ codebase_version: version, fps: 30, total_episodes: 1, features: {} }),
      "meta/tasks.jsonl": oldTasks,
      "meta/episodes.jsonl": oldEpisodes,
    });
    const tasks = join(root, "meta", "tasks.jsonl");
    const episodes = join(root, "meta", "episodes.jsonl");
    t.after(() => cleanup(root));
    const loader = Module as unknown as { _load(request: string, ...args: unknown[]): unknown };
    const load = loader._load;
    t.mock.method(loader, "_load", (request: string, ...args: unknown[]) => {
      if (request === "vscode") return {
        EventEmitter: class { fire() {} dispose() {} },
        window: { createOutputChannel: () => ({ appendLine() {} }) },
      };
      if (request === "./ssh") return { setPinnedTargets() {}, sshCacheRoot: () => join(root, "ssh") };
      return load.call(Module, request, ...args);
    });
    const requireHere = createRequire(__filename);
    const { DatasetService } = requireHere("./datasetService.ts") as { DatasetService: typeof DatasetServiceType };
    const fsModule = requireHere("node:fs/promises") as typeof fs;
    const write = fsModule.writeFile;
    const rename = fsModule.rename;
    let fail = true;
    const failEpisodeWrite = (file: Parameters<typeof fs.writeFile>[0]) => {
      if (file === episodes && fail) {
        fail = false;
        throw new Error("Injected episode write failure");
      }
    };
    t.mock.method(fsModule, "writeFile", async (...args: Parameters<typeof fs.writeFile>) => {
      failEpisodeWrite(args[0]);
      return write(...args);
    });
    t.mock.method(fsModule, "rename", async (...args: Parameters<typeof fs.rename>) => {
      failEpisodeWrite(args[1]);
      return rename(...args);
    });

    const service = new DatasetService({
      globalState: { get: () => [{ id: "local", name: "Fixture", root, source: "manual" }] },
    } as unknown as ExtensionContext);
    const edit = () => action === "rename"
      ? service.renameTask("local", "pick", "place")
      : service.deleteTask("local", "pick");
    await assert.rejects(edit(), /Injected episode write failure/);
    assert.equal(await fs.readFile(tasks, "utf8"), oldTasks);
    assert.equal(await fs.readFile(episodes, "utf8"), oldEpisodes);

    await edit();
    const expected = action === "rename" ? ["place"] : [];
    assert.deepEqual(JSON.parse(await fs.readFile(episodes, "utf8")).tasks, expected);
    const content = (await fs.readFile(tasks, "utf8")).trim();
    assert.deepEqual(content ? [JSON.parse(content).task] : [], expected);
  });
}
