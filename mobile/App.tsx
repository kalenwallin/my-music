import React, { useEffect, useState, useRef } from "react";
import { PermissionsAndroid as P, Platform, BackHandler, Button, Linking } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import Cutter from "./Cutter";
import token from "./secret";
const uri = "http://127.0.0.1:18745/" + token + "/";
export default function App() {
  return (
    <SafeAreaProvider>
      <Library />
    </SafeAreaProvider>
  );
}
function Library() {
  const [songId, cut] = useState("");
  const [accent, setAccent] = useState("");
  const [ready, set] = useState(false),
    ref = useRef<WebView<{}>>(null);
  async function start() {
    if (+Platform.Version >= 33) await P.request(P.PERMISSIONS.POST_NOTIFICATIONS);
    if (
      (await P.request(
        +Platform.Version >= 33
          ? P.PERMISSIONS.READ_MEDIA_AUDIO
          : P.PERMISSIONS.READ_EXTERNAL_STORAGE,
      )) === "granted"
    )
      set(true);
  }
  useEffect(() => {
    start();
  }, []);
  // The album art picker shows recent photos once the user allows photo access.
  async function photos() {
    await P.request(
      +Platform.Version >= 33 ? P.PERMISSIONS.READ_MEDIA_IMAGES : P.PERMISSIONS.READ_EXTERNAL_STORAGE,
    ).catch(() => undefined);
    ref.current?.injectJavaScript("window.loadPhotos?.();true;");
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      ref.current?.injectJavaScript("window.backMusic?.();true");
      return ready;
    });
    return () => sub.remove();
  }, [ready]);
  // The page draws under the status and navigation bars, so Now playing's gradient can fill the
  // screen, and pads its other content by their heights: from its address on the first load, and
  // from a script on later loads and when the bars change, as on rotation.
  const { top, bottom } = useSafeAreaInsets();
  const [source] = useState(() => ({ uri: `${uri}?top=${top}&bottom=${bottom}` }));
  const bars = `document.documentElement.style.cssText += ";--top:${top}px;--bottom:${bottom}px";true;`;
  useEffect(() => {
    ref.current?.injectJavaScript(bars);
  }, [bars]);
  return (
    <SafeAreaView
      edges={["left", "right"]}
      style={{ flex: 1, backgroundColor: "#0d0b0e", justifyContent: "center" }}
    >
      {ready ? (
        <WebView<{}>
          ref={ref}
          source={source}
          injectedJavaScript={bars}
          style={{ backgroundColor: "#0d0b0e" }}
          onShouldStartLoadWithRequest={(r) => r.url.startsWith(uri)}
          onError={() => setTimeout(() => ref.current?.reload(), 1000)}
          onMessage={({ nativeEvent: { data } }) => {
            if (data === "exit") BackHandler.exitApp();
            else if (/^cut:[0-9]+:/.test(data)) {
              const [, id, color] = data.split(":");
              setAccent(color);
              cut(id);
            }
            else if (data === "photos") void photos();
            // Search Album Art opens a Google image search in the browser.
            else if (data.startsWith("open:https://www.google.com/search?"))
              void Linking.openURL(data.slice(5));
          }}
        />
      ) : (
        <Button title="Allow access to music" onPress={start} />
      )}
      {songId ? (
        <Cutter
          songId={songId}
          accent={accent}
          close={(replacedId) => {
            cut("");
            ref.current?.injectJavaScript(
              `window.returnFromCutter?.(${JSON.stringify(replacedId)});true;`,
            );
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
