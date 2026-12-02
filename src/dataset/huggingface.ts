import { createWriteStream } from "node:fs";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import type { DatasetDescriptor } from "../types";
import { ensureCachedFile } from "./cacheFile";

const HUB = "https://huggingface.co";
const METADATA_READY = ".hf-preview-metadata-v1";
const METADATA_FILE = /^meta\/(?:info\.json|stats\.json|tasks\.(?:jsonl|parquet)|episodes\.jsonl|episodes\/episodes_metadata\.json|episodes\/[^/]+\/[^/]+\.parquet)$/;

export interface FetchOptions {
  cacheDir?: string;
  revision?: string;
}

export async function ensureHuggingFaceDataset(
  repoId: string,
  options: FetchOptions = {},
): Promise<DatasetDescriptor> {
  if (!isValidRepoId(repoId)) throw new Error("Expected a Hugging Face repository in namespace/name format.");
  const revision = options.revision ?? "main";
  const cacheRoot = options.cacheDir || path.join(os.homedir(), ".cache", "lerobot-viewer");
  if (!revision || revision === "." || revision === "..") throw new Error("Invalid dataset revision.");
  const repo = encodeRepo(repoId);
  const url = new URL(`/api/datasets/${repo}/revision/${encodeURIComponent(revision)}?expand=sha`, HUB);
  const response = await fetchChecked(url);
  const { sha } = await response.json() as { sha?: string };
  if (typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) throw new Error("Hugging Face did not return a valid dataset commit.");

  const descriptor: DatasetDescriptor = {
    id: `hf:${repoId}@${revision}`,
    name: repoId,
    root: path.join(cacheRoot, "huggingface", "revisions", ...repoId.split("/"), sha),
    repoId,
    hubCommit: sha,
    source: "huggingface",
  };
  await ensureHuggingFaceMetadata(descriptor);
  return descriptor;
}

export async function ensureHuggingFaceMetadata(descriptor: DatasetDescriptor): Promise<void> {
  if (!descriptor.root || !descriptor.repoId) return;

  await ensureCachedFile(path.join(descriptor.root, METADATA_READY), async (marker) => {
    await ensureHuggingFaceFile(descriptor, "meta/info.json");
    const metadata = await listMetadata(descriptor);
    for (let index = 0; index < metadata.length; index += 8) {
      await Promise.all(metadata.slice(index, index + 8).map(
        (file) => ensureHuggingFaceFile(descriptor, file),
      ));
    }
    await fs.writeFile(marker, "");
  });
}

async function listMetadata(descriptor: DatasetDescriptor): Promise<string[]> {
  const { repo, revision } = hubCoordinates(descriptor);
  let url: URL | undefined = new URL(`/api/datasets/${repo}/tree/${revision}/meta?recursive=true`, HUB);
  const files = new Set<string>();
  while (url) {
    const response = await fetchChecked(url);
    const entries = await response.json() as Array<{ type: string; path: string }>;
    for (const entry of entries) {
      if (entry.type === "file" && METADATA_FILE.test(entry.path)) files.add(entry.path);
    }
    const next = response.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    url = next ? new URL(next, url) : undefined;
    if (url && url.origin !== HUB) throw new Error("Unexpected Hugging Face pagination URL.");
  }
  return [...files];
}

export async function ensureHuggingFaceFile(descriptor: DatasetDescriptor, relativePath: string): Promise<void> {
  if (!descriptor.root) throw new Error("Hugging Face dataset cache is missing.");
  const segments = relativePath.replace(/\\/g, "/").split("/");
  if (segments.some((part) => !part || part === "." || part === ".." || part.includes(":"))) {
    throw new Error("Invalid Hugging Face dataset file path.");
  }
  const { repo, revision } = hubCoordinates(descriptor);
  const encodedPath = segments.map(encodeURIComponent).join("/");
  const url = new URL(`/datasets/${repo}/resolve/${revision}/${encodedPath}`, HUB);
  await ensureCachedFile(path.join(descriptor.root, ...segments), async (destination) => {
    const response = await fetchChecked(url);
    if (!response.body) throw new Error(`Hugging Face response has no file body: ${url}`);
    await pipeline(
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
      createWriteStream(destination),
    );
  });
}

function hubCoordinates(descriptor: DatasetDescriptor) {
  const repoId = descriptor.repoId;
  if (!repoId || !isValidRepoId(repoId)) throw new Error("Invalid Hugging Face dataset repository.");
  const prefix = `hf:${repoId}@`;
  const savedRef = descriptor.id.startsWith(prefix) ? descriptor.id.slice(prefix.length) : "main";
  return { repo: encodeRepo(repoId), revision: encodeURIComponent(descriptor.hubCommit ?? savedRef) };
}

function encodeRepo(repoId: string): string {
  return repoId.split("/").map(encodeURIComponent).join("/");
}

async function fetchChecked(url: URL): Promise<Response> {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Hugging Face fetch failed (${response.status} ${response.statusText}) for ${url}`);
  return response;
}

export function isValidRepoId(input: string): boolean {
  return /^[\w.-]+\/[\w.-]+$/.test(input) && input.split("/").every((part) => part !== "." && part !== "..");
}
