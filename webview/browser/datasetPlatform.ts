import { isMissingHandle, type DatasetFolder, type DirectoryHandle } from "./datasetFolders";

type Entry = { file?: () => Promise<File>; children?: () => Promise<string[]> };
type Lookup = (relative: string) => Promise<Entry>;

const datasets = new Map<string, Lookup>();
let nextDataset = 0;

export const path = {
  join(...parts: string[]) {
    const segments: string[] = [];
    for (const part of parts.join("/").split(/[\\/]+/)) {
      if (part === "..") {
        if (segments.length <= 1) throw new Error("File path is outside the selected dataset.");
        segments.pop();
      } else if (part && part !== ".") {
        segments.push(part);
      }
    }
    return `/${segments.join("/")}`;
  },
  basename(file: string) {
    return file.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  },
};

export function mountDataset(folder: DatasetFolder) {
  const root = `/dataset-${++nextDataset}`;
  datasets.set(root, "directory" in folder ? directoryLookup(folder.directory) : fileListLookup(folder.path, folder.files));
  return {
    root,
    name: path.basename(folder.path),
    folder: folder.path,
    dispose() { datasets.delete(root); },
  };
}

function fileListLookup(folder: string, files: File[]): Lookup {
  const directories = new Map<string, Set<string>>([["", new Set()]]);
  const entries = new Map<string, File>();
  for (const file of files) {
    const relative = file.webkitRelativePath.slice(folder.length + 1);
    const segments = relative.split("/");
    let parent = "";
    for (const segment of segments) {
      let children = directories.get(parent);
      if (!children) directories.set(parent, children = new Set());
      children.add(segment);
      parent = parent ? `${parent}/${segment}` : segment;
    }
    entries.set(relative, file);
  }

  return async (relative) => {
    const file = entries.get(relative);
    if (file) return { file: async () => file };
    const children = directories.get(relative);
    if (children) return { children: async () => [...children] };
    throw missing(relative);
  };
}

function directoryLookup(root: DirectoryHandle): Lookup {
  return async (relative) => {
    const segments = relative ? relative.split("/") : [];
    const name = segments.pop();
    let directory: FileSystemDirectoryHandle = root;
    try {
      for (const segment of segments) directory = await directory.getDirectoryHandle(segment);
      if (name) {
        try {
          directory = await directory.getDirectoryHandle(name);
        } catch (error) {
          if (!isMissingHandle(error)) throw error;
          const file = await directory.getFileHandle(name);
          return { file: () => file.getFile() };
        }
      }
      const handle = directory as DirectoryHandle;
      return {
        children: async () => {
          const names: string[] = [];
          for await (const entry of handle.values()) names.push(entry.name);
          return names;
        },
      };
    } catch (error) {
      if (isMissingHandle(error)) throw missing(relative);
      throw error;
    }
  };
}

function missing(file: string): Error {
  return Object.assign(new Error(`File not found: ${file}`), { code: "ENOENT" });
}

function lookup(file: string): Promise<Entry> {
  const [, dataset, ...segments] = file.split("/");
  const mounted = datasets.get(`/${dataset}`);
  if (!mounted) throw missing(file);
  return mounted(segments.join("/"));
}

export async function getLocalFile(file: string): Promise<File> {
  const entry = await lookup(file);
  if (!entry.file) throw new Error(`Expected a file: ${file}`);
  return entry.file();
}

export const fs = {
  async access(file: string) {
    await lookup(file);
  },
  async readFile(file: string, _encoding: "utf8") {
    return (await getLocalFile(file)).text();
  },
  async readdir(dir: string) {
    const entry = await lookup(dir);
    if (!entry.children) throw new Error(`Expected a directory: ${dir}`);
    return entry.children();
  },
  async stat(file: string) {
    const entry = await lookup(file);
    return { isDirectory: () => !!entry.children };
  },
  async writeFile(_file: string, _content: string, _encoding: "utf8") {
    throw new Error("Local browser datasets are read-only.");
  },
};

export async function openParquet(file: string) {
  const blob = await getLocalFile(file);
  return {
    byteLength: blob.size,
    slice(start: number, end?: number) {
      return blob.slice(start, end).arrayBuffer();
    },
  };
}
