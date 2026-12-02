import * as path from "node:path";
import type { DatasetSnapshot, LeRobotEpisode } from "../types";
import { buildDataPath, buildVideoPath, readJson, readJsonlIfExists, serializeJsonl } from "./adapters/util";
import { recoverFileTransactions, withFileTransaction } from "./fileTransaction";

export interface DeleteEpisodesResult {
  deleted: number[];
  deletedFiles: string[];
  missingFiles: string[];
}

const pendingDeletions = new Map<string, Promise<DeleteEpisodesResult>>();

export async function deleteV2Episodes(
  root: string,
  snapshot: DatasetSnapshot,
  episodeIndices: readonly number[],
): Promise<DeleteEpisodesResult> {
  const key = path.resolve(root);
  const prior = pendingDeletions.get(key);
  const pending = (async () => {
    await prior?.catch(() => {});
    await recoverFileTransactions(root);
    return deleteEpisodes(root, snapshot, episodeIndices);
  })();
  pendingDeletions.set(key, pending);
  try {
    return await pending;
  } finally {
    if (pendingDeletions.get(key) === pending) pendingDeletions.delete(key);
  }
}

async function deleteEpisodes(
  root: string,
  snapshot: DatasetSnapshot,
  episodeIndices: readonly number[],
): Promise<DeleteEpisodesResult> {
  if (snapshot.version !== "v2.0" && snapshot.version !== "v2.1") {
    throw new Error("Episode deletion is currently supported only for LeRobot v2.x datasets.");
  }

  const deleteSet = new Set(episodeIndices);
  if (deleteSet.size === 0) {
    return { deleted: [], deletedFiles: [], missingFiles: [] };
  }

  const episodesPath = path.join(root, "meta", "episodes.jsonl");
  const records = await readJsonlIfExists(episodesPath, true);
  if (!records) {
    throw new Error("Could not delete episodes: meta/episodes.jsonl is missing.");
  }

  const present = new Set(
    records
      .map((record) => numberField(record.episode_index ?? record.episodeIndex))
      .filter((idx): idx is number => idx !== undefined),
  );
  const missing = [...deleteSet].filter((idx) => !present.has(idx));
  if (missing.length > 0) {
    throw new Error(`Episode ${missing.join(", ")} not found in meta/episodes.jsonl.`);
  }

  const infoPath = path.join(root, "meta", "info.json");
  const statsPath = path.join(root, "meta", "episodes_stats.jsonl");
  const raw = await readJson(infoPath);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid meta/info.json.");
  const stats = await readJsonlIfExists(statsPath, true);
  const keepEpisode = (record: Record<string, unknown>) => {
    const index = numberField(record.episode_index ?? record.episodeIndex);
    return index === undefined || !deleteSet.has(index);
  };
  const remainingRecords = records.filter(keepEpisode);
  raw.total_episodes = remainingRecords.length;
  raw.total_frames = remainingRecords.reduce((sum, record) => sum + (numberField(record.length) ?? 0), 0);
  if (typeof raw.total_videos === "number") raw.total_videos = remainingRecords.length * snapshot.cameraKeys.length;

  const files = new Set(snapshot.episodes
    .filter((episode) => deleteSet.has(episode.episodeIndex))
    .flatMap((episode) => episodeFiles(root, snapshot, episode)));

  return withFileTransaction(root, async (transaction) => {
    const deletedFiles: string[] = [];
    const missingFiles: string[] = [];
    for (const file of files) {
      const removed = await transaction.remove(file);
      (removed ? deletedFiles : missingFiles).push(file);
    }
    if (stats) await transaction.replace(statsPath, serializeJsonl(stats.filter(keepEpisode)));
    await transaction.replace(infoPath, `${JSON.stringify(raw, null, 2)}\n`);
    await transaction.replace(episodesPath, serializeJsonl(remainingRecords));
    return { deleted: [...deleteSet].sort((a, b) => a - b), deletedFiles, missingFiles };
  });
}

function episodeFiles(root: string, snapshot: DatasetSnapshot, episode: LeRobotEpisode): string[] {
  const chunkSize = snapshot.info.chunksSize ?? 1000;
  const chunkIndex = Math.floor(episode.episodeIndex / chunkSize);
  const dataTemplate = snapshot.info.dataPath ?? "data/chunk-{episode_chunk:03d}/episode_{episode_index:06d}.parquet";
  const videoTemplate = snapshot.info.videoPath ?? "videos/chunk-{episode_chunk:03d}/{video_key}/episode_{episode_index:06d}.mp4";
  const files = [
    path.join(
      root,
      buildDataPath({
        template: dataTemplate,
        chunkIndex,
        fileIndex: 0,
        episodeIndex: episode.episodeIndex,
      }),
    ),
  ];

  for (const videoKey of snapshot.cameraKeys) {
    files.push(
      path.join(
        root,
        buildVideoPath({
          template: videoTemplate,
          chunkIndex,
          fileIndex: 0,
          episodeIndex: episode.episodeIndex,
          videoKey,
        }),
      ),
    );
  }

  return files;
}

function numberField(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
