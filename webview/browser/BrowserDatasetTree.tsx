import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { DatasetSnapshot } from "../../src/types";
import { BrowserExplorerIcon, type ExplorerIcon } from "./BrowserExplorerIcon";

type Selection = { root: string; episodeIndex?: number };
type Dataset = { snapshot: DatasetSnapshot; mount: { root: string; folder: string } };
type Row = {
  id: string;
  dataset: string;
  label: string;
  icon: ExplorerIcon;
  level: number;
  parent?: string;
  secondary?: string;
  title?: string;
  expanded?: boolean;
  selected?: boolean;
  episodeIndex?: number;
  root?: string;
};

export function BrowserDatasetTree({ datasets, selection, onSelect }: {
  datasets: Dataset[];
  selection?: Selection;
  onSelect(root: string, episodeIndex?: number): void;
}) {
  const [expansion, setExpansion] = useState<Map<string, boolean>>(() => new Map());
  const [focus, setFocus] = useState<string>();
  const elements = useRef(new Map<string, HTMLButtonElement>());
  const selectedRoot = selection?.root;

  useEffect(() => {
    if (!selectedRoot) return;
    setExpansion((previous) => previous.has(selectedRoot) ? previous : new Map(previous).set(selectedRoot, true));
  }, [selectedRoot]);

  const rows: Row[] = [];
  for (const { snapshot, mount } of datasets) {
    const { root, folder } = mount;
    const selected = selection?.root === root;
    const expanded = expansion.get(root) ?? selected;
    rows.push({
      id: root, dataset: folder, label: snapshot.descriptor.name, icon: expanded ? "folder-open" : "folder",
      secondary: snapshot.version, title: folder, level: 1, expanded,
    });
    if (!expanded) continue;

    rows.push({
      id: `${root}/metadata`, dataset: folder, label: "Metadata", icon: "metadata",
      parent: root, root, level: 2, selected: selected && selection?.episodeIndex === undefined,
    });
    if (!snapshot.episodes.length) continue;
    const episodes = `${root}/episodes`;
    const showEpisodes = expansion.get(episodes) ?? true;
    rows.push({
      id: episodes, dataset: folder, label: "Episodes", icon: "episodes", parent: root, level: 2,
      secondary: String(snapshot.episodes.length), expanded: showEpisodes,
    });
    if (!showEpisodes) continue;

    for (const episode of snapshot.episodes) {
      rows.push({
        id: `${episodes}/${episode.episodeIndex}`, dataset: folder,
        label: `Episode ${String(episode.episodeIndex).padStart(4, "0")}`, icon: "episode",
        title: episode.tasks.join(" · ") || undefined, parent: episodes, level: 3,
        selected: selected && episode.episodeIndex === selection?.episodeIndex,
        root, episodeIndex: episode.episodeIndex,
      });
    }
  }

  const tabbable = rows.find((row) => row.id === focus) ?? rows.find((row) => row.selected) ?? rows[0];
  const toggle = (row: Row) =>
    setExpansion((previous) => new Map(previous).set(row.id, !row.expanded));

  function navigate(event: KeyboardEvent, row: Row, index: number) {
    let destination: string | undefined;
    switch (event.key) {
      case "ArrowUp": destination = rows[index - 1]?.id; break;
      case "ArrowDown": destination = rows[index + 1]?.id; break;
      case "Home": destination = rows[0]?.id; break;
      case "End": destination = rows.at(-1)?.id; break;
      case "ArrowRight":
        if (row.expanded === false) toggle(row);
        else if (row.expanded && rows[index + 1]?.parent === row.id) destination = rows[index + 1].id;
        break;
      case "ArrowLeft":
        if (row.expanded) toggle(row);
        else destination = row.parent;
        break;
      default: return;
    }
    event.preventDefault();
    if (destination) elements.current.get(destination)?.focus();
  }

  return (
    <nav className="browser-explorer" aria-label="Datasets">
      <div role="tree" aria-label="Dataset folders">
        {rows.map((row, index) => (
          <button
            key={row.id}
            ref={(element) => {
              if (element) elements.current.set(row.id, element);
              else elements.current.delete(row.id);
            }}
            type="button"
            role="treeitem"
            aria-level={row.level}
            aria-expanded={row.expanded}
            aria-selected={row.selected}
            aria-label={row.label}
            className="browser-tree-row"
            data-dataset={row.dataset}
            data-kind={row.icon}
            tabIndex={row.id === tabbable?.id ? 0 : -1}
            title={row.title}
            onFocus={() => setFocus(row.id)}
            onKeyDown={(event) => navigate(event, row, index)}
            onClick={() => {
              if (row.expanded !== undefined) toggle(row);
              else if (row.root) onSelect(row.root, row.episodeIndex);
            }}
          >
            <span className="browser-tree-disclosure" aria-hidden="true">
              {row.expanded !== undefined && (
                <svg viewBox="0 0 16 16"><path d={row.expanded ? "m5 6 3 3 3-3" : "m6 5 3 3-3 3"} /></svg>
              )}
            </span>
            <BrowserExplorerIcon icon={row.icon} />
            <span className="browser-tree-label">{row.label}</span>
            {row.secondary && <span className="browser-tree-secondary">{row.secondary}</span>}
          </button>
        ))}
      </div>
    </nav>
  );
}
