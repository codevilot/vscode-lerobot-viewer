const { execFileSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");
const yauzl = require("yauzl");
const manifest = require("../package.json");
const lockfile = require("../package-lock.json");
const vsce = require.resolve("@vscode/vsce/vsce");
const root = path.resolve(__dirname, "..");

function runVsce(args, stdio) {
  return execFileSync(process.execPath, [vsce, ...args], { cwd: root, encoding: "utf8", stdio });
}

async function readPackagedManifest(archive) {
  const zip = await yauzl.openPromise(archive);
  for await (const entry of zip.eachEntry()) {
    if (entry.fileName !== "extension/package.json") continue;
    const stream = await zip.openReadStreamPromise(entry);
    let json = "";
    stream.setEncoding("utf8");
    for await (const chunk of stream) json += chunk;
    return JSON.parse(json);
  }
  throw new Error("VSIX is missing extension/package.json.");
}

async function main() {
  const tag = process.argv[2];
  const { publisher, name, version } = manifest;
  if (tag !== `v${version}` || !/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Expected release tag v${version}. Bump package.json and package-lock.json first.`);
  }
  if (lockfile.version !== version || lockfile.packages[""].version !== version) {
    throw new Error("package.json and package-lock.json versions differ.");
  }

  const extensionId = `${publisher}.${name}`;
  const listing = JSON.parse(runVsce(["show", extensionId, "--json"], ["ignore", "pipe", "inherit"]));
  if (!Array.isArray(listing.versions) || listing.versionsTruncated) {
    throw new Error(`Could not verify published versions for ${extensionId}.`);
  }
  if (listing.versions.some((published) => published.version === version)) {
    throw new Error(`${extensionId} version ${version} already exists on the Marketplace.`);
  }

  const archive = path.resolve(root, process.argv[3] ?? `${name}-${version}.vsix`);
  if (existsSync(archive)) throw new Error(`VSIX already exists at ${archive}. Choose a new output path.`);
  runVsce(["package", "--out", archive], "inherit");
  const packaged = await readPackagedManifest(archive);
  if (packaged.version !== version || packaged.publisher !== publisher || packaged.name !== name) {
    throw new Error("VSIX identity does not match the release manifest and tag.");
  }
  console.log(`Verified ${extensionId}@${version} for ${tag}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
