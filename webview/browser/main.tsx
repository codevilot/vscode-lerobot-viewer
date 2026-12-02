import { createRoot } from "react-dom/client";
import { installWebviewBridge } from "../lib/vscode";
import { BrowserViewer } from "./BrowserViewer";

let state: unknown;
installWebviewBridge({
  postMessage() {},
  onMessage: () => () => {},
  getState: <T,>() => state as T | undefined,
  setState: (value) => { state = value; },
});

createRoot(document.getElementById("root")!).render(<BrowserViewer />);
