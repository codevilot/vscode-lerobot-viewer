import * as path from "node:path";
import type { DatasetSnapshot, LeRobotEpisode } from "../types";
import { log, logError } from "../log";
import { exists } from "./adapters/util";
import { decodeEpisodeSignals } from "./episodeSignals";
import { ensureRemoteDatasetFile, isRemoteDataset } from "./remoteFile";

export type { EpisodeSignals } from "./episodeSignals";

export function readEpisodeSignals(snapshot: DatasetSnapshot, episode: LeRobotEpisode) {
  const { descriptor } = snapshot;
  const root = descriptor.root;
  const prepare = root && isRemoteDataset(descriptor)
    ? async (relative: string) => {
      if (!(await exists(path.join(root, relative)))) await ensureRemoteDatasetFile(descriptor, relative);
    }
    : undefined;
  return decodeEpisodeSignals(snapshot, episode, prepare, { info: log, error: logError });
}
