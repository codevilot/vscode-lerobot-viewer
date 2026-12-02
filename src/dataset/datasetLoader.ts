// Facade over the adapter layer. The rest of the extension only depends
// on this module — it does not import adapters directly. That way the
// version-dispatch policy lives in one place.

import * as path from "node:path";
import * as vscode from "vscode";
import { log, logError } from "../log";
import type {
  DatasetDescriptor,
  DatasetSnapshot,
  LeRobotEpisode,
  LeRobotInfo,
} from "../types";
import { loadDatasetSnapshot } from "./datasetSnapshot";
import { getAdapter } from "./adapters";
import type { VideoLocation } from "./adapters";
import { buildVideoPath, exists } from "./adapters/util";
import { ensureHuggingFaceMetadata } from "./huggingface";
import { ensureRemoteDatasetFile, isRemoteDataset } from "./remoteFile";
import { recoverFileTransactions } from "./fileTransaction";

export async function isLeRobotDataset(root: string): Promise<boolean> {
  return exists(path.join(root, "meta", "info.json"));
}

export async function loadDataset(descriptor: DatasetDescriptor): Promise<DatasetSnapshot> {
  if (!descriptor.root) {
    throw new Error(
      `Dataset ${descriptor.name} has no local root; remote-only loading is not yet implemented.`,
    );
  }
  if (descriptor.source === "huggingface") await ensureHuggingFaceMetadata(descriptor);
  if (descriptor.source !== "ssh") await recoverFileTransactions(descriptor.root);
  return loadDatasetSnapshot(descriptor, { info: log, error: logError });
}

export async function resolveVideoUri(
  snapshot: DatasetSnapshot,
  episode: LeRobotEpisode,
  videoKey: string,
): Promise<{ uri: vscode.Uri; location: VideoLocation } | undefined> {
  if (!snapshot.descriptor.root) return undefined;
  const { descriptor } = snapshot;
  if (isRemoteDataset(descriptor)) {
    const relative = predictVideoRelative(snapshot, episode, videoKey);
    try {
      await ensureRemoteDatasetFile(descriptor, relative);
    } catch (err) {
      log(`${descriptor.source} video fetch failed for ${relative}: ${(err as Error).message}`);
    }
  }
  const adapter = getAdapter(snapshot.version);
  const location = await adapter.resolveVideo(
    { root: snapshot.descriptor.root, info: snapshot.info },
    episode,
    videoKey,
  );
  if (!location) return undefined;
  return { uri: vscode.Uri.file(location.path), location };
}

/**
 * Compute the dataset-relative POSIX path for a video without any I/O.
 * Mirrors the template logic inside the adapters so remote pre-fetch can
 * run before the adapter's existence check.
 */
function predictVideoRelative(
  snapshot: DatasetSnapshot,
  episode: LeRobotEpisode,
  videoKey: string,
): string {
  const videoShard = episode.videoShards?.[videoKey];
  const dataShard = episode.dataShard;
  const chunkSize = snapshot.info.chunksSize ?? 1000;
  return buildVideoPath({
    template: snapshot.info.videoPath ?? defaultVideoTemplate(snapshot.version),
    chunkIndex:
      videoShard?.chunkIndex ?? dataShard?.chunkIndex ?? Math.floor(episode.episodeIndex / chunkSize),
    fileIndex: videoShard?.fileIndex ?? dataShard?.fileIndex ?? 0,
    episodeIndex: episode.episodeIndex,
    videoKey,
  });
}

export { predictDataRelative } from "./episodePaths";

function defaultVideoTemplate(version: DatasetSnapshot["version"]): string {
  return version === "v3.0"
    ? "videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4"
    : "videos/chunk-{episode_chunk:03d}/{video_key}/episode_{episode_index:06d}.mp4";
}

export type { LeRobotInfo, LeRobotEpisode };
