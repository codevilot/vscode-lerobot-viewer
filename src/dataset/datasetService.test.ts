import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ExtensionContext } from "vscode";
import type { DatasetService as DatasetServiceType } from "./datasetService";

test("a slower Hub registration cannot overwrite a more recent registration", async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), "lerobot-hf-register-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const loader = Module as unknown as { _load(request: string, ...args: unknown[]): unknown };
  const load = loader._load;
  t.mock.method(loader, "_load", (request: string, ...args: unknown[]) => {
    if (request === "vscode") return {
      EventEmitter: class { fire() {} dispose() {} },
      workspace: { getConfiguration: () => ({ get: () => root }) },
      window: { createOutputChannel: () => ({ appendLine() {} }) },
    };
    if (request === "./ssh") return {
      setPinnedTargets() {},
      sshCacheRoot: () => join(root, "ssh"),
    };
    return load.call(Module, request, ...args);
  });
  const requireHere = createRequire(__filename);
  const { DatasetService } = requireHere("./datasetService.ts") as { DatasetService: typeof DatasetServiceType };
  const service = new DatasetService({
    globalState: { get: () => [], update: async () => {} },
  } as unknown as ExtensionContext);

  const oldCommit = "a".repeat(40);
  const newCommit = "b".repeat(40);
  let ref = oldCommit;
  let signalStarted!: () => void;
  let resume!: () => void;
  const entered = new Promise<void>((resolve) => { signalStarted = resolve; });
  const gate = new Promise<void>((resolve) => { resume = resolve; });
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname.includes("/revision/")) return Response.json({ sha: ref });
    if (url.pathname.includes("/tree/")) return Response.json([]);
    if (url.pathname.includes(`/resolve/${oldCommit}/`)) {
      signalStarted();
      await gate;
    }
    return Response.json({ total_episodes: 1 });
  });

  const first = service.addHuggingFaceRepo("org/race");
  await entered;
  try {
    ref = newCommit;
    const updated = await service.addHuggingFaceRepo("org/race");
    assert.equal(updated?.hubCommit, newCommit);
  } finally {
    resume();
    await first;
  }
  assert.equal(service.get("hf:org/race@main")?.hubCommit, newCommit);
});
