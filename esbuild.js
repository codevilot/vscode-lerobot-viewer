// Bundles two artifacts:
//   dist/extension.js  — Node target, consumed by VS Code
//   dist/webview.js    — Browser target, loaded inside the webview iframe
//   dist/webview.css   — Tailwind output for the webview
//
// Tailwind is run as a separate CLI step (postcss) so we don't need the
// esbuild postcss plugin (avoids one more transitive dep).

const esbuild = require("esbuild");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs/promises");

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

/** @type {import('esbuild').BuildOptions} */
const extensionBuild = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  platform: "node",
  target: "node18",
  format: "cjs",
  // ssh2 ships native bindings (cpu-features, sshcrypto.node) that esbuild
  // can't bundle. Keep ssh2 + cpu-features external — node resolves them
  // from node_modules at runtime. ssh2-sftp-client itself is pure JS, so
  // we bundle it together with its transitive deps (readable-stream,
  // util-deprecate, string_decoder, safe-buffer, …).
  //
  // Why this matters: vsce's dep walker doesn't always include hoisted
  // transitives — the 0.1.0 vsix shipped ssh2-sftp-client + readable-stream
  // but not util-deprecate. Because `connection.ts` statically imports
  // ssh2-sftp-client at module top, the missing transitive made the whole
  // bundle throw at `require()` time, before `activate()` ever ran. VS Code
  // then reported "command 'lerobotViewer.addDatasetFolder' not found" (and
  // the rest) for every button in the welcome view. Bundling the JS deps
  // takes vsce out of the loop for them.
  external: ["vscode", "ssh2", "cpu-features"],
  sourcemap: !production,
  minify: production,
  logLevel: "info",
};

/** @type {import('esbuild').BuildOptions} */
const webviewBuild = {
  entryPoints: ["webview/main.tsx"],
  bundle: true,
  outfile: "dist/webview.js",
  platform: "browser",
  target: "es2020",
  format: "iife",
  // Use the React 17+ automatic JSX runtime so we don't need `import React`
  // in every component file.
  jsx: "automatic",
  jsxImportSource: "react",
  sourcemap: !production,
  minify: production,
  define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development") },
  logLevel: "info",
  loader: { ".css": "empty" },
};

function runTailwind(output = "dist/webview.css") {
  const args = [
    path.join("node_modules", ".bin", "tailwindcss"),
    "-i", "webview/main.css",
    "-o", output,
    "--postcss",
  ];
  if (production) args.push("--minify");
  if (watch) args.push("--watch");
  const child = spawn(process.execPath, args, { stdio: "inherit" });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Tailwind exited with code ${code}`));
    });
  });
}

async function main() {
  if (process.argv.includes("--standalone")) {
    const output = "dist/browser";
    await fs.mkdir(output, { recursive: true });
    await Promise.all([
      esbuild.build({ ...webviewBuild, entryPoints: ["webview/browser/main.tsx"], outfile: `${output}/viewer.js` }),
      runTailwind(`${output}/viewer.css`),
      ...["index.html", "browser.css", "preview-dex3.webp", "preview-so101.webp"].map((file) => fs.copyFile(`webview/browser/${file}`, `${output}/${file}`)),
    ]);
    return;
  }
  if (watch) {
    const [extCtx, webCtx] = await Promise.all([
      esbuild.context(extensionBuild),
      esbuild.context(webviewBuild),
    ]);
    await Promise.all([extCtx.watch(), webCtx.watch()]);
    void runTailwind().catch(console.error);
    console.log("[esbuild] watching...");
  } else {
    await Promise.all([
      esbuild.build(extensionBuild),
      esbuild.build(webviewBuild),
    ]);
    await runTailwind();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
