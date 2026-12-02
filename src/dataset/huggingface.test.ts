import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ensureHuggingFaceDataset, ensureHuggingFaceFile, ensureHuggingFaceMetadata } from "./huggingface";

test("Hugging Face caches paginated metadata and downloads media only on demand", async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), "lerobot-hf-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const shard = "meta/episodes/chunk-000/file-000.parquet";
  const video = "videos/cam/chunk-000/file-000.mp4";
  const requests: string[] = [];
  let failVideo = true;
  t.mock.method(globalThis, "fetch", async (request: URL) => {
    requests.push(request.pathname);
    if (request.pathname.includes("/tree/")) {
      if (request.searchParams.has("cursor")) return Response.json([{ type: "file", path: shard }]);
      return Response.json([{ type: "file", path: "meta/info.json" }], {
        headers: { Link: '<?recursive=true&cursor=next>; rel="next"' },
      });
    }
    const relative = request.pathname.split("/resolve/preview/")[1];
    if (relative === video && failVideo) return new Response(null, { status: 503 });
    return new Response(relative);
  });

  const descriptor = await ensureHuggingFaceDataset("org/example", { cacheDir: root, revision: "preview" });
  assert.ok(descriptor.root);
  assert.equal(await fs.readFile(join(descriptor.root, shard), "utf8"), shard);
  assert.equal(requests.filter((request) => request.includes("/tree/")).length, 2);
  assert.equal(requests.filter((request) => request.endsWith(video)).length, 0);
  await ensureHuggingFaceMetadata(descriptor);
  assert.equal(requests.filter((request) => request.includes("/tree/")).length, 2);

  await assert.rejects(ensureHuggingFaceFile(descriptor, video), /503/);
  await assert.rejects(fs.access(join(descriptor.root, video)), { code: "ENOENT" });
  failVideo = false;
  await Promise.all([ensureHuggingFaceFile(descriptor, video), ensureHuggingFaceFile(descriptor, video)]);
  assert.equal(requests.filter((request) => request.endsWith(video)).length, 2);
  assert.equal(await fs.readFile(join(descriptor.root, video), "utf8"), video);
});
