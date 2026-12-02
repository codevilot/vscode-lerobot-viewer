type Entry = { file?: File; children?: Set<string> };

const entries = new Map<string, Entry>();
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

export function mountDataset(files: File[]) {
  const root = `/dataset-${++nextDataset}`;
  const name = files[0]?.webkitRelativePath.split("/")[0];
  if (!name) throw new Error("Choose a dataset folder.");
  const directory: Entry = { children: new Set() };
  entries.set(root, directory);
  const mounted = [root];

  for (const file of files) {
    const segments = file.webkitRelativePath.split("/").slice(1);
    let current = root;
    let currentEntry = directory;
    segments.forEach((segment, index) => {
      currentEntry.children?.add(segment);
      current = path.join(current, segment);
      let entry = entries.get(current);
      if (!entry) {
        entry = index === segments.length - 1 ? { file } : { children: new Set() };
        entries.set(current, entry);
        mounted.push(current);
      }
      currentEntry = entry;
    });
  }

  return {
    root,
    name,
    dispose() {
      for (const key of mounted) entries.delete(key);
    },
  };
}

function lookup(file: string): Entry {
  const entry = entries.get(file);
  if (!entry) throw Object.assign(new Error(`File not found: ${file}`), { code: "ENOENT" });
  return entry;
}

export function getLocalFile(file: string): File {
  const entry = lookup(file);
  if (!entry.file) throw new Error(`Expected a file: ${file}`);
  return entry.file;
}

export const fs = {
  async access(file: string) {
    lookup(file);
  },
  async readFile(file: string, _encoding: "utf8") {
    return getLocalFile(file).text();
  },
  async readdir(dir: string) {
    return [...(lookup(dir).children ?? [])];
  },
  async stat(file: string) {
    const entry = lookup(file);
    return { isDirectory: () => !!entry.children };
  },
  async writeFile(_file: string, _content: string, _encoding: "utf8") {
    throw new Error("Local browser datasets are read-only.");
  },
};

export async function openParquet(file: string) {
  const blob = getLocalFile(file);
  return {
    byteLength: blob.size,
    slice(start: number, end?: number) {
      return blob.slice(start, end).arrayBuffer();
    },
  };
}
