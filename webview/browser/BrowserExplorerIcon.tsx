export type ExplorerIcon = "folder" | "folder-open" | "folder-add" | "episodes" | "metadata" | "episode";

const paths: Record<ExplorerIcon, string> = {
  "folder-add": "M14 7V6H8L6 4H2v9h7m3-5v6m-3-3h6",
  folder: "M2 4h4l2 2h6v7H2z",
  "folder-open": "M2 12V4h4l2 2h6v2M2 13l2-5h11l-2 5z",
  episodes: "M5 4h9M5 8h9M5 12h9M2 4h.1M2 8h.1M2 12h.1",
  metadata: "M8 7v4m0-6h.01M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  episode: "M7 5.2 10.8 8 7 10.8zM14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
};

export function BrowserExplorerIcon({ icon }: { icon: ExplorerIcon }) {
  return <svg className="browser-tree-icon" viewBox="0 0 16 16" aria-hidden="true"><path d={paths[icon]} /></svg>;
}
