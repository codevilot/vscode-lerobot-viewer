export type DirectoryHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemHandle>;
};

export type DatasetFolder =
  | { path: string; files: File[] }
  | { path: string; directory: DirectoryHandle };

const SEARCH_DEPTH = 8;
const SKIP_DIRECTORIES = new Set(["node_modules", "dist", "out", "build", "__pycache__"]);
const DATASET_DIRECTORIES = new Set(["meta", "data", "videos", "images"]);

export function isMissingHandle(error: unknown): boolean {
  return error instanceof DOMException && ["NotFoundError", "TypeMismatchError"].includes(error.name);
}

export function getDirectoryPicker() {
  if (!window.isSecureContext || window.top !== window) return undefined;
  const picker = (window as Window & {
    showDirectoryPicker?: (options: { mode: "read" }) => Promise<DirectoryHandle>;
  }).showDirectoryPicker;
  return picker?.bind(window);
}

export async function findDatasetDirectories(root: DirectoryHandle): Promise<DatasetFolder[]> {
  const found: DatasetFolder[] = [];
  const pending = [{ path: root.name, directory: root, depth: 0 }];
  for (let index = 0; index < pending.length; index++) {
    const { path, directory, depth } = pending[index];
    try {
      const isDataset = await directory.getDirectoryHandle("meta")
        .then((meta) => meta.getFileHandle("info.json"))
        .then(() => true, (error: unknown) => {
          if (isMissingHandle(error)) return false;
          throw error;
        });

      if (isDataset) found.push({ path, directory });
      if (depth === SEARCH_DEPTH) continue;

      const children: DirectoryHandle[] = [];
      for await (const entry of directory.values()) {
        if (entry.kind !== "directory" || entry.name.startsWith(".") ||
            SKIP_DIRECTORIES.has(entry.name) || (isDataset && DATASET_DIRECTORIES.has(entry.name))) continue;
        children.push(entry as DirectoryHandle);
      }
      children.sort((first, second) => first.name.localeCompare(second.name));
      for (const child of children) {
        pending.push({ path: `${path}/${child.name}`, directory: child, depth: depth + 1 });
      }
    } catch (error) {
      // A revoked or restricted nested folder should not hide its siblings.
      if (index === 0 || !(error instanceof DOMException) ||
          !["NotAllowedError", "NotReadableError", "NotFoundError", "SecurityError"].includes(error.name)) {
        throw error;
      }
    }
  }
  return found;
}

export function findDatasetFolders(files: File[]): DatasetFolder[] {
  const folders = new Map<string, File[]>();
  const infoSuffix = "/meta/info.json";
  for (const file of files) {
    const relative = file.webkitRelativePath;
    if (relative.endsWith(infoSuffix)) folders.set(relative.slice(0, -infoSuffix.length), []);
  }
  for (const file of files) {
    let slash = file.webkitRelativePath.lastIndexOf("/");
    while (slash > 0) {
      const parent = file.webkitRelativePath.slice(0, slash);
      const folderFiles = folders.get(parent);
      if (folderFiles) {
        folderFiles.push(file);
        break;
      }
      slash = parent.lastIndexOf("/");
    }
  }
  return [...folders].map(([path, files]) => ({ path, files }))
    .sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
}
