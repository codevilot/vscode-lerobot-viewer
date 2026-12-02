import * as path from "node:path";
import * as vscode from "vscode";
import type { DatasetDescriptor } from "../types";
import { ensureHuggingFaceFile } from "./huggingface";
import { ensureSshFile } from "./ssh";

export function isRemoteDataset(descriptor: DatasetDescriptor): boolean {
  return descriptor.source === "ssh" || descriptor.source === "huggingface";
}

export async function ensureRemoteDatasetFile(descriptor: DatasetDescriptor, relativePath: string): Promise<void> {
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: `LeRobot · ${path.basename(relativePath)}` },
    (progress) => descriptor.source === "ssh"
      ? ensureSshFile(descriptor, relativePath, (message) => progress.report({ message }))
      : ensureHuggingFaceFile(descriptor, relativePath),
  );
}
