import { fs, path } from "#dataset-platform";
import type { DatasetDescriptor, DatasetSnapshot, FeatureStats, LeRobotEpisode, TaskInfo } from "../types";
import { detectDatasetVersion } from "./DatasetVersionDetector";
import { getAdapter, type DatasetAdapter } from "./adapters";
import { classifyFeatures, exists } from "./adapters/util";

export interface DatasetLogger {
  info(message: string): void;
  error(message: string, error: unknown): void;
}

export async function loadDatasetSnapshot(descriptor: DatasetDescriptor, logger?: DatasetLogger): Promise<DatasetSnapshot> {
  if (!descriptor.root) throw new Error(`Dataset ${descriptor.name} has no local root.`);
  const detection = await detectDatasetVersion(descriptor.root);
  logger?.info(`Dataset version for ${descriptor.name}: ${detection.version} (${detection.reason})`);

  const adapter = getAdapter(detection.version);
  const info = await adapter.loadInfo(descriptor.root);
  const ctx = { root: descriptor.root, info };
  const [episodes, rawTasks, stats] = await Promise.all([
    adapter.loadEpisodes(ctx),
    adapter.loadTasks(ctx),
    loadStats(descriptor.root, logger),
  ]);
  const adapterWarnings = collectAdapterWarnings(adapter);
  const classification = classifyFeatures(info.features);
  const tasks = annotateTaskCounts(rawTasks, episodes);
  const splits = parseSplits(info.splits);

  return {
    descriptor,
    info,
    episodes,
    cameraKeys: classification.cameraKeys,
    stateKeys: classification.stateKeys,
    actionKeys: classification.actionKeys,
    velocityKeys: classification.velocityKeys,
    effortKeys: classification.effortKeys,
    environmentStateKeys: classification.environmentStateKeys,
    rewardKey: classification.rewardKey,
    doneKey: classification.doneKey,
    successKey: classification.successKey,
    truncatedKey: classification.truncatedKey,
    taskIndexKey: classification.taskIndexKey,
    tasks,
    stats,
    splits,
    version: detection.version,
    warnings: [...detection.warnings, ...adapterWarnings],
  };
}

/**
 * Read meta/stats.json (LeRobot's dataset-wide normalization stats). Supports
 * the canonical layout where each feature maps to {min,max,mean,std,q01,q99}
 * arrays. Missing/malformed fields are simply skipped — never throw.
 */
async function loadStats(root: string, logger?: DatasetLogger): Promise<Record<string, FeatureStats>> {
  const file = path.join(root, "meta", "stats.json");
  if (!(await exists(file))) return {};
  try {
    const raw = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
    const out: Record<string, FeatureStats> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (!value || typeof value !== "object") continue;
      const v = value as Record<string, unknown>;
      out[key] = {
        min: toNumberArray(v.min),
        max: toNumberArray(v.max),
        mean: toNumberArray(v.mean),
        std: toNumberArray(v.std),
        q01: toNumberArray(v.q01),
        q99: toNumberArray(v.q99),
        count: typeof v.count === "number" ? v.count : undefined,
      };
    }
    return out;
  } catch (err) {
    logger?.error(`reading stats.json from ${root}`, err);
    return {};
  }
}

function toNumberArray(value: unknown): number[] | undefined {
  if (Array.isArray(value)) {
    const flat: number[] = [];
    const visit = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(visit);
      else if (typeof v === "number") flat.push(v);
    };
    visit(value);
    return flat.length > 0 ? flat : undefined;
  }
  if (typeof value === "number") return [value];
  return undefined;
}

/**
 * Parse info.splits values like {"train": "0:200", "val": "200:250"} into a
 * Record<string, [from, to]> for easier consumption.
 */
function parseSplits(raw?: Record<string, string>): Record<string, [number, number]> {
  if (!raw) return {};
  const out: Record<string, [number, number]> = {};
  for (const [name, range] of Object.entries(raw)) {
    const m = /^(\d+):(\d+)$/.exec(range.trim());
    if (m) out[name] = [Number(m[1]), Number(m[2])];
  }
  return out;
}

function annotateTaskCounts(tasks: TaskInfo[], episodes: LeRobotEpisode[]): TaskInfo[] {
  if (tasks.length === 0 && episodes.length === 0) return [];
  const counts = new Map<string, number>();
  for (const ep of episodes) {
    for (const t of ep.tasks) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  // If we have a declared task list, preserve its ordering and fill in counts.
  if (tasks.length > 0) {
    return tasks.map((t) => ({ ...t, episodeCount: counts.get(t.task) ?? 0 }));
  }
  // Otherwise, derive distinct tasks from episode entries.
  const out: TaskInfo[] = [];
  let i = 0;
  for (const [task, episodeCount] of counts) {
    out.push({ taskIndex: i++, task, episodeCount });
  }
  return out;
}

function collectAdapterWarnings(adapter: DatasetAdapter): string[] {
  // Adapters expose an optional `warnings` array (V30Adapter populates it
  // during loadEpisodes). Read defensively to avoid coupling.
  const candidate = (adapter as unknown as { warnings?: unknown }).warnings;
  return Array.isArray(candidate) ? candidate.filter((w) => typeof w === "string") : [];
}
