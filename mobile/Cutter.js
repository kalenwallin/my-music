import { Modal, ToastAndroid } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import React, { useImperativeHandle, useMemo, useRef } from "react";
import { requireNativeModule } from "expo";
import { WebView } from "react-native-webview";
import { FFmpegKit, ReturnCode } from "@wekor/ffmpeg-kit-react-native";
import { formats, extension, renderArgs, loudnessArgs, replayGain } from "./audio.generated";
import token from "./secret";
import html from "./editor.generated";
const docs = requireNativeModule("CutterDocuments");
const baseUrl = "https://cutter.invalid/";
export default function Cutter({ songId, accent, close, ref }) {
  const web = useRef(null),
    file = useRef(null);
  // Back, and the notification opening Now playing, leave through the editor's own back button,
  // which does nothing while a save runs.
  const back = () =>
    web.current?.injectJavaScript("document.getElementById('close-cutter')?.click();true;");
  useImperativeHandle(ref, () => ({ back }));
  // The editor's palette is mixed from --accent, so it matches the player's accent colour.
  const source = useMemo(
    () => ({
      html: /^#[0-9a-f]{6}$/i.test(accent)
        ? html.replace("<html>", `<html style="--accent:${accent}">`)
        : html,
      baseUrl,
    }),
    [accent],
  );
  async function message(event) {
    const {
      op,
      id,
      ext,
      blocks,
      replace,
      offset,
      message: status,
      replacedId,
    } = JSON.parse(event.nativeEvent.data);
    const respond = (value, error) =>
      web.current?.injectJavaScript(
        "window.reply(" + JSON.stringify({ id, value, error }) + ");true;",
      );
    try {
      if (op === "close") {
        if (status) ToastAndroid.show(status, ToastAndroid.SHORT);
        return close(replacedId === songId ? songId : "");
      }
      if (op === "pause") {
        const response = await fetch("http://127.0.0.1:18745/" + token + "/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({ op: "pause" }),
        });
        if (!response.ok || (await response.json()).playing)
          throw Error("Could not pause MyMusic.");
        respond(true);
      } else if (op === "library") {
        file.current = await docs.library(songId);
        respond(file.current);
      } else if (op === "open") {
        const picked = await docs.open();
        if (picked) file.current = picked;
        respond(picked);
      } else if (op === "chunk") respond(await docs.chunk(offset));
      else if (op === "save") {
        const { path, name } = file.current;
        if (replace && extension(name) !== ext) throw Error("Format mismatch");
        const output = path + ".edited." + ext;
        const session = await FFmpegKit.executeWithArguments(renderArgs(path, output, blocks, ext, replace && !file.current.libraryId));
        if (!ReturnCode.isSuccess(await session.getReturnCode()))
          throw Error(
            "Could not save as " + ext.toUpperCase() + "." +
              // A replacement has to keep the original's format.
              (replace ? " Original unchanged." : ext === "wav" ? "" : " Try WAV."),
          );
        let gain = "";
        if (replace) {
          const measured = await FFmpegKit.executeWithArguments(loudnessArgs(output));
          if (ReturnCode.isSuccess(await measured.getReturnCode()))
            gain = replayGain(await measured.getAllLogsAsString());
        }
        if (replace && file.current.libraryId) {
          const response = await fetch(
            "http://127.0.0.1:18745/" + token + "/api/replace/" + songId,
            {
              method: "POST",
              headers: { "X-Format": ext, "X-ReplayGain": gain },
              body: "",
            },
          );
          const result = await response.json();
          if (!result.saved) throw Error(result.error || "Replacement was not confirmed.");
          return respond(true);
        }
        respond(
          await docs.save(
            output,
            name.replace(/\.[^.]+$/, "") + " (cut)." + ext,
            formats[ext][0],
            replace,
            gain,
          ),
        );
      }
    } catch (e) {
      respond(null, e.message);
    }
  }
  return (
    <Modal onRequestClose={back}>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: "#101312" }}>
          <WebView
            ref={web}
            style={{ backgroundColor: "#101312" }}
            source={source}
            onMessage={message}
            onShouldStartLoadWithRequest={(r) =>
              r.url === baseUrl || r.url === "about:blank"
            }
            mediaPlaybackRequiresUserAction={false}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
