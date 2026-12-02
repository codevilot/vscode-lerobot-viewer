import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { serveVideo } from "./videoServer";

test("shared video streams survive until the last preview releases them", async () => {
  const root = await mkdtemp(join(tmpdir(), "lerobot-video-"));
  const file = join(root, "sample.mp4");
  const first = new AbortController();
  const second = new AbortController();
  const replacement = new AbortController();
  try {
    await writeFile(file, Buffer.from([0, 1, 2, 3]));
    const [url, sharedUrl] = await Promise.all([
      serveVideo(file, first.signal),
      serveVideo(file, second.signal),
    ]);
    assert.equal(sharedUrl, url);

    first.abort();
    const range = await fetch(sharedUrl, { headers: { Range: "bytes=1-2" } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get("content-range"), "bytes 1-2/4");
    assert.deepEqual(new Uint8Array(await range.arrayBuffer()), Uint8Array.of(1, 2));

    second.abort();
    const replacementUrl = await serveVideo(file, replacement.signal);
    await assert.rejects(fetch(url));
    const fullVideo = await fetch(replacementUrl);
    assert.equal(fullVideo.status, 200);
    assert.deepEqual(new Uint8Array(await fullVideo.arrayBuffer()), Uint8Array.of(0, 1, 2, 3));
  } finally {
    first.abort();
    second.abort();
    replacement.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("closing during video server startup does not close the replacement", async () => {
  const first = new AbortController();
  const replacement = new AbortController();
  try {
    const pending = serveVideo(__filename, first.signal);
    first.abort();
    const ready = serveVideo(__filename, replacement.signal);
    await assert.rejects(pending, { name: "AbortError" });
    const response = await fetch(await ready);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  } finally {
    first.abort();
    replacement.abort();
  }
});
