import React, { useEffect, useState, useRef } from "react";
import { PermissionsAndroid as P, Platform, BackHandler, Button, Linking } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import Cutter from "./Cutter";
import token from "./secret";
const uri = "http://127.0.0.1:18745/" + token + "/";
export default function App() {
  const [songId, cut] = useState("");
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
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#0d0b0e", justifyContent: "center" }}>
        {ready ? (
          <WebView<{}>
            ref={ref}
            source={{ uri }}
            style={{ backgroundColor: "#0d0b0e" }}
            onShouldStartLoadWithRequest={(r) => r.url.startsWith(uri)}
            onError={() => setTimeout(() => ref.current?.reload(), 1000)}
            onMessage={({ nativeEvent: { data } }) => {
              if (data === "exit") BackHandler.exitApp();
              else if (/^cut:[0-9]+$/.test(data)) cut(data.slice(4));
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
            close={(replacedId) => {
              cut("");
              ref.current?.injectJavaScript(
                `window.returnFromCutter?.(${JSON.stringify(replacedId)});true;`,
              );
            }}
          />
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
