// Tiny HTTP server that serves video files with Range support. VS Code's
// webview local server may buffer large mp4 files eagerly; this keeps large
// previews streamable without loading the entire file into memory.

import * as http from "node:http";
import * as fs from "node:fs";
import * as path from "node:path";

interface VideoServer {
  server: http.Server;
  url: Promise<string>;
  users: number;
}

const servers = new Map<string, VideoServer>();

export function serveVideo(filePath: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const key = path.resolve(filePath);
  const entry = servers.get(key) ?? startServer(key);
  entry.users++;

  const release = () => {
    if (--entry.users === 0) stopServer(key, entry);
  };
  signal.addEventListener("abort", release, { once: true });

  return entry.url.then((url) => {
    signal.throwIfAborted();
    return url;
  }, (error) => {
    if (!signal.aborted) {
      signal.removeEventListener("abort", release);
      release();
    }
    throw error;
  });
}

function startServer(key: string): VideoServer {
  const server = http.createServer((req, res) => {
    if (!req.url || !req.url.startsWith("/video")) {
      res.writeHead(404);
      res.end();
      return;
    }
    serveWithRange(req, res, key);
  });

  const url = new Promise<string>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr !== "string") {
        resolve(`http://127.0.0.1:${addr.port}/video`);
      } else {
        reject(new Error("Failed to start video server"));
      }
    });
  });
  const entry = { server, url, users: 0 };
  servers.set(key, entry);
  return entry;
}

function stopServer(key: string, entry: VideoServer): void {
  if (servers.get(key) === entry) servers.delete(key);
  // The listen callback can still be pending when the last view closes.
  void entry.url.then(() => {
    entry.server.close();
    entry.server.closeAllConnections();
  }, () => {});
}

function serveWithRange(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string,
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404);
    res.end();
    return;
  }

  const fileSize = stat.size;
  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = parseInt(match[1], 10);
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      if (start >= fileSize || end >= fileSize || start > end) {
        res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": "video/mp4",
      });
      streamVideo(filePath, res, { start, end });
      return;
    }
  }

  res.writeHead(200, {
    "Content-Length": fileSize,
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
  });
  streamVideo(filePath, res);
}

function streamVideo(
  filePath: string,
  response: http.ServerResponse,
  range?: { start: number; end: number },
): void {
  const stream = fs.createReadStream(filePath, range);
  stream.on("error", () => response.destroy());
  response.on("close", () => stream.destroy());
  stream.pipe(response);
}
