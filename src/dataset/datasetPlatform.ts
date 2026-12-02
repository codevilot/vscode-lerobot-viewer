export * as fs from "node:fs/promises";
export { default as path } from "node:path";

export async function openParquet(file: string) {
  const { asyncBufferFromFile } = await import("hyparquet");
  return asyncBufferFromFile(file);
}
