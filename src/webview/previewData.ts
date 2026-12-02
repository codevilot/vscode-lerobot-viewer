import type { DatasetMetadataView, DatasetSnapshot, EpisodePreviewData, LeRobotEpisode } from "../types";
import type { EpisodeSignals } from "../dataset/episodeSignals";
import type { EpisodePreviewMeta, EpisodePreviewSignals } from "./protocol";

export function buildEpisodeMeta(
  snapshot: DatasetSnapshot,
  episode: LeRobotEpisode,
  cameras: EpisodePreviewData["cameras"],
  rerunEnabled = false,
): EpisodePreviewMeta {
  const episodeSplit = pickSplitForEpisode(snapshot.splits, episode.episodeIndex);

  return {
    dataset: snapshot.descriptor,
    version: snapshot.version,
    info: snapshot.info,
    episode,
    cameras,
    stateNames: collectFeatureNames(snapshot.info.features, snapshot.stateKeys),
    actionNames: collectFeatureNames(snapshot.info.features, snapshot.actionKeys),
    velocityNames: collectFeatureNames(snapshot.info.features, snapshot.velocityKeys),
    effortNames: collectFeatureNames(snapshot.info.features, snapshot.effortKeys),
    environmentStateNames: collectFeatureNames(
      snapshot.info.features,
      snapshot.environmentStateKeys,
    ),
    rerunEnabled,
    tasks: snapshot.tasks,
    episodeLengths: snapshot.episodes.map((e) => e.length || 0),
    totalEpisodes: snapshot.info.totalEpisodes,
    stats: snapshot.stats,
    splits: snapshot.splits,
    episodeSplit,
  };
}

export function buildPreviewSignals(signals: EpisodeSignals): EpisodePreviewSignals {
  return {
    state: signals.state,
    action: signals.action,
    velocity: signals.velocity,
    effort: signals.effort,
    environmentState: signals.environmentState,
    reward: signals.reward,
    done: signals.done,
    success: signals.success,
    truncated: signals.truncated,
    taskIndices: signals.taskIndices,
    signalsWarning: signals.warning,
  };
}

function collectFeatureNames(
  features: Record<string, { names?: unknown }>,
  keys: string[],
): string[] | undefined {
  const collected: string[] = [];
  for (const key of keys) {
    const f = features[key];
    if (!f) continue;
    if (Array.isArray(f.names)) {
      collected.push(...(f.names as string[]));
    } else if (f.names && typeof f.names === "object") {
      // Some datasets nest names under a sub-key like {"motors": [...]}.
      for (const v of Object.values(f.names as Record<string, unknown>)) {
        if (Array.isArray(v)) collected.push(...(v as string[]));
      }
    }
  }
  return collected.length > 0 ? collected : undefined;
}

function pickSplitForEpisode(
  splits: Record<string, [number, number]>,
  episodeIndex: number,
): string | undefined {
  for (const [name, [from, to]] of Object.entries(splits)) {
    if (episodeIndex >= from && episodeIndex < to) return name;
  }
  return undefined;
}

export function buildMetadataView(snapshot: DatasetSnapshot): DatasetMetadataView {
  return {
    descriptor: snapshot.descriptor,
    version: snapshot.version,
    info: snapshot.info,
    cameraKeys: snapshot.cameraKeys,
    stateKeys: snapshot.stateKeys,
    actionKeys: snapshot.actionKeys,
    velocityKeys: snapshot.velocityKeys,
    effortKeys: snapshot.effortKeys,
    environmentStateKeys: snapshot.environmentStateKeys,
    rewardKey: snapshot.rewardKey,
    doneKey: snapshot.doneKey,
    successKey: snapshot.successKey,
    truncatedKey: snapshot.truncatedKey,
    taskIndexKey: snapshot.taskIndexKey,
    tasks: snapshot.tasks,
    stats: snapshot.stats,
    splits: snapshot.splits,
    episodeLengths: snapshot.episodes.map((e) => e.length || 0),
    warnings: snapshot.warnings,
  };
}
