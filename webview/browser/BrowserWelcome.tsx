import { getDirectoryPicker } from "./datasetFolders";

const examples = [
  {
    name: "Unitree G1 Dex3",
    task: "Picking up a white cup with a three-finger hand",
    image: "preview-dex3.webp",
    source: "https://huggingface.co/datasets/lewislf/G1_Dex3_pick_white_cup_right8_1squeeze",
    credit: "lewislf · MIT",
  },
  {
    name: "SO-101 arm",
    task: "Picking up and placing a LEGO brick",
    image: "preview-so101.webp",
    source: "https://huggingface.co/datasets/lerobot/svla_so101_pickplace",
    credit: "Hugging Face LeRobot · Apache-2.0",
  },
];

export function BrowserWelcome() {
  return (
    <div className="browser-welcome">
      <h2>View a local LeRobot dataset</h2>
      <ol>
        <li>Click <strong>Select Dataset Folder</strong>.</li>
        <li>Choose a folder containing <code>meta/info.json</code>, or choose a parent folder to find datasets inside it.</li>
        <li>Expand a dataset in the sidebar and select an episode to see its video and signal graphs.</li>
      </ol>
      <p>
        {getDirectoryPicker()
          ? "Folder access is read-only. Your dataset stays on this device."
          : "Your browser may label the folder chooser “Upload”. The files stay on this device."}
      </p>
      <section className="browser-examples" aria-label="Example episode previews">
        {examples.map((example) => (
          <figure key={example.name}>
            <a href={`./${example.image}`} target="_blank" rel="noreferrer">
              <img
                src={`./${example.image}`}
                alt={`LeRobot Viewer showing ${example.name} footage and synchronized signal graphs`}
                width={1440}
                height={900}
              />
            </a>
            <figcaption>
              <strong>{example.name}</strong>
              <span>{example.task}</span>
              <a href={example.source} target="_blank" rel="noreferrer">{example.credit}</a>
            </figcaption>
          </figure>
        ))}
      </section>
    </div>
  );
}
