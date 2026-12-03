const paths = {
  chevron: "m6 4 4 4-4 4",
  folder: "M2 12V4.5a1 1 0 0 1 1-1h3.1L8 5h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z",
  "folder-open": "M2 12V4.5a1 1 0 0 1 1-1h3.1L8 5h5a1 1 0 0 1 1 1M3 13h9a1 1 0 0 0 1-.7l1.4-4A1 1 0 0 0 13.5 7h-8a1 1 0 0 0-1 .7L2.3 12a.7.7 0 0 0 .7 1Z",
  "folder-add": "M9 13H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1h3.1L8 5h5a1 1 0 0 1 1 1v1m-2 2v5m-2.5-2.5h5",
  episodes: "M5 4.5h8.5M5 8h8.5M5 11.5h8.5M2.5 4.5h.01M2.5 8h.01M2.5 11.5h.01",
  metadata: "M8 7.5V11m0-6h.01M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  episode: "M3 4.5h10a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM7 6.5 9.5 8 7 9.5Z",
  play: "M5.5 3.5 12 8l-6.5 4.5z",
  pause: "M6 4v8m4-8v8",
  previous: "m9.5 4-4 4 4 4",
  next: "m6.5 4 4 4-4 4",
  "jump-back": "M4 4v8m7-8L6 8l5 4",
  "jump-forward": "M12 4v8M5 4l5 4-5 4",
  "hide-camera": "m3 3 10 10M6 4.3c.6-.2 1.3-.3 2-.3 2.7 0 4.7 1.4 6 4-.4.7-.8 1.4-1.4 1.9M10 11.7c-.6.2-1.3.3-2 .3-2.7 0-4.7-1.4-6-4 .4-.7.8-1.4 1.4-1.9",
  expand: "M9.5 2.5h4v4m0-4L9 7M6.5 13.5h-4v-4m0 4L7 9",
  restore: "M13.5 2.5 9 7m0-4v4h4M2.5 13.5 7 9m0 4V9H3",
} as const;

export type ViewerIconName = keyof typeof paths;

export function ViewerIcon({ icon, className = "" }: { icon: ViewerIconName; className?: string }) {
  return (
    <svg className={`lr-viewer-icon ${className}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={paths[icon]} />
    </svg>
  );
}
