import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ensureHuggingFaceDataset, ensureHuggingFaceFile, ensureHuggingFaceMetadata } from "./huggingface";

test("Hugging Face caches paginated metadata and downloads media only on demand", async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), "lerobot-hf-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const commit = "c".repeat(40);
  const shard = "meta/episodes/chunk-000/file-000.parquet";
  const video = "videos/cam/chunk-000/file-000.mp4";
  const requests: string[] = [];
  let failVideo = true;
  t.mock.method(globalThis, "fetch", async (request: URL) => {
    requests.push(request.pathname);
    if (request.pathname.endsWith("/revision/preview")) return Response.json({ sha: commit });
    if (request.pathname.includes("/tree/")) {
      if (request.searchParams.has("cursor")) return Response.json([{ type: "file", path: shard }]);
      return Response.json([{ type: "file", path: "meta/info.json" }], {
        headers: { Link: '<?recursive=true&cursor=next>; rel="next"' },
      });
    }
    const relative = request.pathname.split(`/resolve/${commit}/`)[1];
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

test("re-adding a Hub branch refreshes changed metadata and pins lazy media to its commit", async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), "lerobot-hf-readd-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const commits = ["a".repeat(40), "b".repeat(40)];
  const requests: string[] = [];
  let remote = 0;
  t.mock.method(globalThis, "fetch", async (request: URL) => {
    requests.push(request.pathname);
    if (request.pathname.endsWith("/revision/main")) return Response.json({ sha: commits[remote] });
    if (request.pathname.includes("/tree/")) return Response.json([{ type: "file", path: "meta/info.json" }]);
    const revision = request.pathname.split("/resolve/")[1]?.split("/")[0];
    const index = revision === "main" ? remote : commits.indexOf(revision);
    if (request.pathname.endsWith("/meta/info.json")) return Response.json({ total_episodes: index + 1 });
    return new Response(`video from revision ${index + 1}`);
  });

  const add = () => ensureHuggingFaceDataset("org/readd", { cacheDir: root });
  const first = await add();
  remote = 1;
  const updated = await add();
  assert.ok(first.root && updated.root);
  const count = async (cacheRoot: string) =>
    JSON.parse(await fs.readFile(join(cacheRoot, "meta/info.json"), "utf8")).total_episodes;
  assert.equal(await count(updated.root), 2);
  assert.equal(await count(first.root), 1);
  assert.equal(first.id, updated.id);
  assert.notEqual(first.root, updated.root);

  const video = "videos/cam/chunk-000/file-000.mp4";
  await ensureHuggingFaceFile(first, video);
  assert.equal(await fs.readFile(join(first.root, video), "utf8"), "video from revision 1");
  const unchanged = await add();
  assert.equal(unchanged.root, updated.root);
  assert.equal(requests.filter((request) => request.endsWith("/meta/info.json")).length, 2);
});
