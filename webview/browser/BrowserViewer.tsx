import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { getAdapter } from "../../src/dataset/adapters";
import { loadDatasetSnapshot } from "../../src/dataset/datasetSnapshot";
import { decodeEpisodeSignals } from "../../src/dataset/episodeSignals";
import type { DatasetSnapshot, EpisodePreviewData } from "../../src/types";
import { buildEpisodeMeta, buildMetadataView, buildPreviewSignals } from "../../src/webview/previewData";
import { App } from "../App";
import { MetadataView } from "../MetadataView";
import { getLocalFile, mountDataset } from "./datasetPlatform";

type Dataset = { snapshot: DatasetSnapshot; mount: ReturnType<typeof mountDataset> };

export function BrowserViewer() {
  const [dataset, setDataset] = useState<Dataset>();
  const [episodeIndex, setEpisodeIndex] = useState<number>();
  const [showMetadata, setShowMetadata] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ episode: EpisodePreviewData; loading: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);

  useEffect(() => {
    input.current?.setAttribute("webkitdirectory", "");
  }, []);

  useEffect(() => () => dataset?.mount.dispose(), [dataset]);

  async function openFolder(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    const current = ++request.current;
    setOpening(true);
    setError("");
    let mount: ReturnType<typeof mountDataset> | undefined;
    try {
      mount = mountDataset(files);
      getLocalFile(`${mount.root}/meta/info.json`);
      const snapshot = await loadDatasetSnapshot({
        id: `browser:${mount.name}`, name: mount.name, root: mount.root, source: "manual",
      });
      if (request.current !== current) return;
      setDataset({ snapshot, mount });
      mount = undefined;
      setEpisodeIndex(snapshot.episodes[0]?.episodeIndex);
      setShowMetadata(!snapshot.episodes.length);
    } catch (error) {
      if (request.current === current) {
        const err = error as Error & { code?: string };
        setError(err.code === "ENOENT" ? "Choose the dataset folder that contains meta/info.json." : err.message);
      }
    } finally {
      mount?.dispose();
      if (request.current === current) setOpening(false);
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
        const locations = await Promise.all(snapshot.cameraKeys.map(async (key) => ({
          key, location: await adapter.resolveVideo(ctx, episode, key),
        })));
        if (cancelled) return;
        const cameras = locations.map(({ key, location }) => {
          if (!location) return { key };
          const videoUri = URL.createObjectURL(getLocalFile(location.path));
          urls.push(videoUri);
          return { key, videoUri, shardFrameRange: location.shardFrameRange, note: location.note };
        });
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

  return (
    <div className="browser-shell">
      <header className="browser-toolbar">
        <h1>LeRobot Viewer</h1>
        <input ref={input} type="file" multiple hidden onChange={openFolder} aria-label="Dataset folder" />
        <button onClick={() => input.current?.click()}>Open Dataset Folder</button>
        {dataset && (
          <>
            <span className="browser-dataset" title={dataset.snapshot.descriptor.name}>
              {dataset.snapshot.descriptor.name} · {dataset.snapshot.version}
            </span>
            <label>
              Episode
              <select
                value={episodeIndex ?? ""}
                disabled={!dataset.snapshot.episodes.length}
                onChange={(event) => {
                  setEpisodeIndex(Number(event.target.value));
                  setShowMetadata(false);
                  setPreview(undefined);
                  setError("");
                }}
              >
                {dataset.snapshot.episodes.map((ep) => (
                  <option key={ep.episodeIndex} value={ep.episodeIndex}>{ep.episodeIndex}</option>
                ))}
              </select>
            </label>
            <button
              disabled={!dataset.snapshot.episodes.length}
              onClick={() => {
                setShowMetadata((showing) => !showing);
                setPreview(undefined);
                setError("");
              }}
            >
              {showMetadata ? "Episode Preview" : "Dataset Metadata"}
            </button>
          </>
        )}
      </header>
      {error && <p className="browser-error" role="alert">{error}</p>}
      {opening && <p className="browser-status" role="status">Loading dataset…</p>}
      <main className="browser-content">
        {dataset && showMetadata ? (
          <MetadataView key={dataset.mount.root} initial={buildMetadataView(dataset.snapshot)} />
        ) : ready && preview ? (
          <App data={preview.episode} signalsLoading={preview.loading} />
        ) : dataset ? (
          <p className="browser-status" role="status">Loading episode…</p>
        ) : (
          <div className="browser-welcome">
            <h2>Open a LeRobot dataset</h2>
            <p>Choose the folder that contains <code>meta/info.json</code>.</p>
            <p>Videos and signals are read locally in your browser.</p>
          </div>
        )}
      </main>
    </div>
  );
}
