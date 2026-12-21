import { extension, formats } from "./audio.mjs";
let request = 0;
const waiting = new Map();
function native(info) {
  window.reply ??= (r) => {
    const w = waiting.get(r.id);
    waiting.delete(r.id);
    if (w) r.error ? w.reject(Error(r.error)) : w.resolve(r.value);
  };
  return new Promise((resolve, reject) => {
    const id = ++request;
    waiting.set(id, { resolve, reject });
    window.ReactNativeWebView.postMessage(JSON.stringify({ ...info, id }));
  });
}
export const pausePhone = () => native({ op: "pause" });
async function api(info, file) {
  const form = new FormData();
  form.append("info", JSON.stringify(info));
  if (file) form.append("file", file);
  const r = await fetch("/audio-api", {
    method: "POST",
    body: form,
    headers: { "X-Cutter": "1" },
  });
  if (!r.ok) throw Error(await r.text());
  return r;
}
// Android keeps the opened track in its cache. Read it back in chunks.
async function cached(size) {
  const data = new Uint8Array(size);
  for (let offset = 0; offset < size;) {
    const chunk = atob(await native({ op: "chunk", offset }));
    for (let i = 0; i < chunk.length; i++) data[offset++] = chunk.charCodeAt(i);
  }
  return data.buffer;
}
export const listPhone = async () => (await api({ op: "list" })).json();
export async function openFile(mobile, row) {
  if (mobile) {
    const f = await native({ op: row ? "library" : "open" });
    if (!f) return;
    return { ...f, data: await cached(f.size), replace: true };
  }
  let opened;
  if (row?.libraryId) {
    const response = await fetch("/api/audio/" + encodeURIComponent(row.libraryId), {
      cache: "no-store",
    });
    if (!response.ok) throw Error("Could not open song. Check the phone connection.");
    const data = await response.arrayBuffer();
    opened = { ...row, data, file: new File([data], row.name), replace: true, model: "MyMusic" };
  } else if (row) {
    const data = await (await api({ op: "open", id: row.id })).arrayBuffer();
    opened = { ...row, data, replace: true };
  } else {
    let handle, file;
    if (window.showOpenFilePicker) {
      [handle] = await showOpenFilePicker({
        types: [
          {
            description: "Audio",
            accept: { "audio/*": Object.keys(formats).map((k) => "." + k) },
          },
        ],
      });
      file = await handle.getFile();
    } else {
      file = await new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "audio/*";
        input.onchange = () => resolve(input.files[0]);
        input.oncancel = () => resolve();
        input.click();
      });
      if (!file) return;
    }
    const data = await file.arrayBuffer();
    opened = { name: file.name, file, handle, data, replace: !!handle };
  }
  return opened;
}
async function fingerprint(blob) {
  const bytes = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function saveFile(mobile, f, blocks, ext, replace) {
  const info = { op: "save", blocks, ext, replace };
  if (mobile) return (await native(info)) ? "Saved on Android" : null;
  if (f.id) return "Saved to " + (await (await api({ ...info, id: f.id })).text());
  if (replace && f.libraryId) {
    if (extension(f.name) !== ext) throw Error("Match the original format to replace.");
    const state = await (await fetch("/api/state", { cache: "no-store" })).json();
    if (state.libraryRevision === undefined)
      throw Error("Update MyMusic on Android before replacing songs.");
    // The Android library writer restores and verifies all tags and embedded pictures.
    // It also refreshes ReplayGain track values with the loudness measured here.
    const rendered = await api({ ...info, library: true }, f.file);
    const edited = await rendered.blob();
    const response = await fetch("/api/replace/" + encodeURIComponent(f.libraryId), {
      method: "POST",
      headers: {
        "X-Format": ext,
        "X-Original": await fingerprint(f.file),
        "X-Edited": await fingerprint(edited),
        "X-ReplayGain": rendered.headers.get("X-ReplayGain") || "",
      },
      body: edited,
    });
    if (!response.ok) throw Error("Could not verify replacement. Check the song on Android.");
    const result = await response.json();
    if (!result.saved) throw Error(result.error || "Replacement was not confirmed.");
    return "Replaced " + f.name + " on Android";
  }
  const suggestedName = f.name.replace(/\.[^.]+$/, "") + " (cut)." + ext;
  let target;
  if (replace) {
    target = f.handle;
    if ((await target.requestPermission({ mode: "readwrite" })) !== "granted")
      throw Error("Write access declined");
  } else if (window.showSaveFilePicker) {
    target = await showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: ext.toUpperCase(),
          accept: { [formats[ext][0]]: ["." + ext] },
        },
      ],
    });
    if (f.handle && (await target.isSameEntry(f.handle)))
      throw Error("Choose another name or use Replace");
    if (extension(target.name) !== ext) throw Error("Use the ." + ext + " extension");
  }
  const blob = await (await api(info, f.file)).blob();
  if (target) {
    if (replace) {
      const current = await target.getFile();
      if (current.size !== f.file.size || current.lastModified !== f.file.lastModified)
        throw Error("File changed. Reopen it first.");
    }
    const stream = await target.createWritable();
    await stream.write(blob);
    await stream.close();
    return "Saved " + target.name;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return "Download started";
}
