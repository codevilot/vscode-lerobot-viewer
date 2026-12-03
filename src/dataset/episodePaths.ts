import type { DatasetSnapshot, LeRobotEpisode } from "../types";
import { buildDataPath } from "./adapters/util";

/**
 * Compute the dataset-relative POSIX path for an episode's data parquet
 * file. Used by parquetReader to locate local and remote data files.
 */
export function predictDataRelative(
  snapshot: DatasetSnapshot,
  episode: LeRobotEpisode,
): string {
  const chunkSize = snapshot.info.chunksSize ?? 1000;
  return buildDataPath({
    template: snapshot.info.dataPath ?? defaultDataTemplate(snapshot.version),
    chunkIndex: episode.dataShard?.chunkIndex ?? Math.floor(episode.episodeIndex / chunkSize),
    fileIndex: episode.dataShard?.fileIndex ?? 0,
    episodeIndex: episode.episodeIndex,
  });
}

function defaultDataTemplate(version: DatasetSnapshot["version"]): string {
  return version === "v3.0"
    ? "data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet"
    : "data/chunk-{episode_chunk:03d}/episode_{episode_index:06d}.parquet";
}
