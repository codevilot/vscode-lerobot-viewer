import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { getAdapter } from "../../src/dataset/adapters";
import { loadDatasetSnapshot } from "../../src/dataset/datasetSnapshot";
import { decodeEpisodeSignals } from "../../src/dataset/episodeSignals";
import type { DatasetSnapshot, EpisodePreviewData } from "../../src/types";
import { buildEpisodeMeta, buildMetadataView, buildPreviewSignals } from "../../src/webview/previewData";
import { App } from "../App";
import { MetadataView } from "../MetadataView";
import { BrowserWelcome } from "./BrowserWelcome";
import { getLocalFile, mountDataset } from "./datasetPlatform";
import { findDatasetDirectories, findDatasetFolders, getDirectoryPicker, type DatasetFolder } from "./datasetFolders";

type Dataset = { snapshot: DatasetSnapshot; mount: ReturnType<typeof mountDataset> };

export function BrowserViewer() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selection, setSelection] = useState<{ root: string; episodeIndex?: number }>();
  const [opening, setOpening] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ episode: EpisodePreviewData; loading: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const mounts = useRef(new Set<Dataset["mount"]>());
  const dataset = datasets.find((item) => item.mount.root === selection?.root);
  const episodeIndex = selection?.episodeIndex;
  const showMetadata = !!dataset && episodeIndex === undefined;

  useEffect(() => {
    input.current?.setAttribute("webkitdirectory", "");
    const opened = mounts.current;
    return () => {
      for (const mount of opened) mount.dispose();
      opened.clear();
    };
  }, []);

  function selectFolder(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length) void loadFolders(async () => findDatasetFolders(files));
  }

  function chooseFolder() {
    const picker = getDirectoryPicker();
    if (!picker) {
      input.current?.click();
      return;
    }
    void loadFolders(async () => findDatasetDirectories(await picker({ mode: "read" })));
  }

  async function loadFolders(discover: () => Promise<DatasetFolder[]>) {
    const current = ++request.current;
    setOpening((count) => count + 1);
    setError("");
    try {
      const folders = await discover();
      if (!folders.length) {
        if (request.current === current) {
          setError("Select a folder containing at least one LeRobot dataset (meta/info.json).");
        }
        return;
      }
      const loaded: Dataset[] = [];
      const failures: string[] = [];
      for (const folder of folders) {
        const mount = mountDataset(folder);
        try {
          const snapshot = await loadDatasetSnapshot({
            id: `browser:${mount.root}`, name: mount.name, root: mount.root, source: "manual",
          });
          mounts.current.add(mount);
          loaded.push({ snapshot, mount });
        } catch (error) {
          mount.dispose();
          failures.push(`${folder.path}: ${(error as Error).message}`);
        }
      }

      if (loaded.length) setDatasets((previous) => [...previous, ...loaded]);
      if (request.current === current) {
        const first = loaded[0];
        if (first) {
          setPreview(undefined);
          setSelection({ root: first.mount.root, episodeIndex: first.snapshot.episodes[0]?.episodeIndex });
        }
        if (failures.length) setError(failures.join("\n"));
      }
    } catch (error) {
      if (request.current === current && (error as Error).name !== "AbortError") {
        setError((error as Error).message);
      }
    } finally {
      setOpening((count) => count - 1);
    }
  }

  useEffect(() => {
    if (!dataset || showMetadata) return;
    const { snapshot, mount } = dataset;
    const episode = snapshot.episodes.find((item) => item.episodeIndex === episodeIndex);
    if (!episode) return;

    let cancelled = false;
    const urls: string[] = [];
    const adapter = getAdapter(snapshot.version);
    const ctx = { root: mount.root, info: snapshot.info };
    void (async () => {
      try {
        const cameras = await Promise.all(snapshot.cameraKeys.map(async (key) => {
          const location = await adapter.resolveVideo(ctx, episode, key);
          if (!location || cancelled) return { key };
          const file = await getLocalFile(location.path);
          if (cancelled) return { key };
          const videoUri = URL.createObjectURL(file);
          urls.push(videoUri);
          return { key, videoUri, shardFrameRange: location.shardFrameRange, note: location.note };
        }));
        if (cancelled) return;
        const meta = buildEpisodeMeta(snapshot, episode, cameras);
        setPreview({ episode: meta, loading: true });
        const signals = await decodeEpisodeSignals(snapshot, episode);
        if (!cancelled) setPreview({ episode: { ...meta, ...buildPreviewSignals(signals) }, loading: false });
      } catch (error) {
        if (!cancelled) setError((error as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [dataset, episodeIndex, showMetadata]);

  const ready = preview?.episode.episode.episodeIndex === episodeIndex &&
    preview?.episode.dataset.root === dataset?.mount.root;

  function selectPreview(root: string, index?: number) {
    if (selection?.root === root && episodeIndex === index) return;
    ++request.current;
    setSelection({ root, episodeIndex: index });
    setPreview(undefined);
    setError("");
  }

  return (
    <div className="browser-shell">
      <aside className="browser-sidebar" aria-label="LeRobot dataset explorer">
        <header className="browser-sidebar-header">
          <h1>LeRobot Viewer</h1>
          <input ref={input} type="file" multiple hidden onChange={selectFolder} aria-label="Dataset folder" />
          <button className="browser-select-folder" onClick={chooseFolder}>
            Select Dataset Folder
          </button>
        </header>
        {datasets.length > 0 && (
          <nav className="browser-explorer" aria-label="Datasets">
            {datasets.map(({ snapshot, mount }) => {
              const selected = selection?.root === mount.root;
              return (
                <details key={mount.root} open={selected} className="browser-dataset-group">
                  <summary className="browser-dataset" title={mount.folder}>
                    <span className="browser-dataset-name">{snapshot.descriptor.name}</span>
                    <span className="browser-dataset-version">{snapshot.version}</span>
                  </summary>
                  <button
                    className="browser-explorer-row"
                    aria-current={selected && showMetadata ? "page" : undefined}
                    onClick={() => selectPreview(mount.root)}
                  >
                    Metadata
                  </button>
                  <details open className="browser-episodes">
                    <summary>Episodes <span>{snapshot.episodes.length}</span></summary>
                    {snapshot.episodes.map((episode) => (
                      <button
                        key={episode.episodeIndex}
                        className="browser-explorer-row browser-episode-row"
                        aria-current={selected && episodeIndex === episode.episodeIndex ? "page" : undefined}
                        onClick={() => selectPreview(mount.root, episode.episodeIndex)}
                      >
                        Episode {String(episode.episodeIndex).padStart(4, "0")}
                      </button>
                    ))}
                  </details>
                </details>
              );
            })}
          </nav>
        )}
      </aside>
      <section className="browser-main" aria-label="Viewer">
        {error && <p className="browser-error" role="alert">{error}</p>}
        {opening > 0 && <p className="browser-status" role="status">Loading dataset…</p>}
        <div className="browser-content">
          {dataset && showMetadata ? (
            <MetadataView key={dataset.mount.root} initial={buildMetadataView(dataset.snapshot)} />
          ) : ready && preview ? (
            <App data={preview.episode} signalsLoading={preview.loading} />
          ) : dataset ? (
            !error && <p className="browser-status" role="status">Loading episode…</p>
          ) : (
            <BrowserWelcome />
          )}
        </div>
      </section>
    </div>
  );
}
