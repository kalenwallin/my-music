import React, { useEffect, useState, useRef } from "react";
import { PermissionsAndroid as P, Platform, BackHandler, Button } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import token from "./secret";
const uri = "http://127.0.0.1:18745/" + token + "/";
export default function App() {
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
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      ref.current?.injectJavaScript("window.backMusic?.();true");
      return ready;
    });
    return () => sub.remove();
  }, [ready]);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#171719", justifyContent: "center" }}>
        {ready ? (
          <WebView<{}>
            ref={ref}
            source={{ uri }}
            style={{ backgroundColor: "#171719" }}
            onShouldStartLoadWithRequest={(r) => r.url.startsWith(uri)}
            onError={() => setTimeout(() => ref.current?.reload(), 1000)}
            onMessage={() => BackHandler.exitApp()}
          />
        ) : (
          <Button title="Allow access to music" onPress={start} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
