import React, { useEffect, useState, useRef } from "react";
import {
  PermissionsAndroid as P,
  Platform,
  BackHandler,
  Linking,
  AppState,
  Keyboard,
  View,
  Text,
  Pressable,
  StyleSheet,
} from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import Cutter from "./Cutter";
import token from "./secret";
const uri = "http://127.0.0.1:18745/" + token + "/";
// The notification opens the app at this address (MainActivity.NOW_PLAYING) to show Now playing.
const nowPlaying = "mymusic://now-playing";
const audio = +Platform.Version >= 33 ? P.PERMISSIONS.READ_MEDIA_AUDIO : P.PERMISSIONS.READ_EXTERNAL_STORAGE;
// "checking" draws nothing, so the Allow screen shows only when access was refused, not while
// Android answers for a permission that was already granted.
type Access = "checking" | "granted" | "denied";
// Tells the app once the library page has drawn, so the native splash over it can go.
const drawn = `(function wait() {
  if (!document.querySelector("main")) return requestAnimationFrame(wait);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => window.ReactNativeWebView.postMessage("drawn")),
  );
})();`;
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
  const [access, setAccess] = useState<Access>("checking"),
    ready = access === "granted",
    [loading, setLoading] = useState(true),
    ref = useRef<WebView<{}>>(null),
    cutter = useRef<{ back(): void }>(null);
  async function start(fromButton = false) {
    if (+Platform.Version >= 33) await P.request(P.PERMISSIONS.POST_NOTIFICATIONS);
    // A refusal faster than anyone could answer a prompt means Android showed none: it stops
    // asking after the user refuses twice, so the button opens the app's settings instead. The
    // request's own "never_ask_again" can't tell this apart: it also comes back when the user
    // dismisses the first prompt, after which Android does ask again. (Android's invisible
    // permission screen still pauses the app, so AppState can't tell either.)
    const asked = Date.now();
    const result = await P.request(audio);
    setAccess(result === "granted" ? "granted" : "denied");
    if (result !== "granted" && fromButton && Date.now() - asked < 500) void Linking.openSettings();
  }
  useEffect(() => {
    start();
  }, []);
  // Coming back from Settings with access turned on opens the library.
  useEffect(() => {
    if (access !== "denied") return;
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "active" && (await P.check(audio))) setAccess("granted");
    });
    return () => sub.remove();
  }, [access]);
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
  // A tap on the notification opens Now playing: as the first page when it launched the app, and
  // over whatever shows, the audio cutter included, when the app was already open.
  const [source, setSource] = useState<{ uri: string }>();
  useEffect(() => {
    function shortcut(url?: string | null) {
      const match = /^mymusic:\/\/(album|artist|album_artist|composer|genre)\?name=([^&]+)/.exec(url || "");
      if (!match) return;
      try {
        return { kind: match[1], name: decodeURIComponent(match[2]) };
      } catch {
        return;
      }
    }
    const load = (url?: string | null) => {
      const link = shortcut(url);
      const target = link ? "&" + link.kind + "=" + encodeURIComponent(link.name) : url === nowPlaying ? "&now" : "";
      setSource({ uri: `${uri}?top=${top}&bottom=${bottom}${target}` });
    };
    Linking.getInitialURL().then(load, () => load());
    const sub = Linking.addEventListener("url", ({ url }) => {
      const link = shortcut(url);
      if (link) {
        cutter.current?.back();
        ref.current?.injectJavaScript(`window.showCategory?.("${link.kind}",${JSON.stringify(link.name)});true;`);
        return;
      }
      if (url !== nowPlaying) return;
      cutter.current?.back();
      ref.current?.injectJavaScript("window.showNowPlaying?.();true;");
    });
    return () => sub.remove();
  }, []);
  // The page ends at the top of the keyboard while it's open. Left to itself, the WebView keeps the
  // page full height and slides it up, which pushes the top of the page off the screen. The keyboard
  // covers the navigation bar, which its reported height leaves out, so the page needs no space for
  // the bar.
  const [keyboard, setKeyboard] = useState<number>();
  useEffect(() => {
    const subs = [
      Keyboard.addListener("keyboardDidShow", (e) => setKeyboard(e.endCoordinates.height)),
      Keyboard.addListener("keyboardDidHide", () => setKeyboard(undefined)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const typing = keyboard !== undefined;
  const bars = `document.documentElement.style.cssText += ";--top:${top}px;--bottom:${typing ? 0 : bottom}px";true;`;
  useEffect(() => {
    ref.current?.injectJavaScript(bars);
  }, [bars]);
  return (
    <SafeAreaView
      edges={["left", "right"]}
      style={{ flex: 1, backgroundColor: "#0d0b0e", justifyContent: "center" }}
    >
      {ready && source ? (
        <WebView<{}>
          ref={ref}
          source={source}
          injectedJavaScript={drawn + bars}
          style={{ backgroundColor: "#0d0b0e" }}
          containerStyle={{ marginBottom: typing ? keyboard + bottom : 0 }}
          onShouldStartLoadWithRequest={(r) => r.url.startsWith(uri)}
          onError={() => setTimeout(() => ref.current?.reload(), 1000)}
          // In case the page never says it has drawn, the splash still goes.
          onLoad={() => setTimeout(() => setLoading(false), 2000)}
          onMessage={({ nativeEvent: { data } }) => {
            if (data === "drawn") setLoading(false);
            else if (data === "exit") BackHandler.exitApp();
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
      ) : access !== "denied" ? (
        // The message's space is kept, so nothing moves when it shows.
        <Splash>
          <Text style={[note, { opacity: 0 }]}>Reading your library…</Text>
        </Splash>
      ) : (
        <Splash>
          <Pressable
            onPress={() => void start(true)}
            android_ripple={{ color: "#0002" }}
            style={({ pressed }) => ({
              backgroundColor: "#65ffac",
              borderRadius: 7,
              paddingVertical: 12,
              paddingHorizontal: 20,
              overflow: "hidden",
              transform: [{ scale: pressed ? 0.97 : 1 }],
            })}
          >
            <Text style={{ color: "#111", fontSize: 16, fontWeight: "500" }}>
              Allow access to music
            </Text>
          </Pressable>
        </Splash>
      )}
      {ready && loading ? (
        <Splash cover>
          <Text style={note}>Reading your library…</Text>
        </Splash>
      ) : null}
      {songId ? (
        <Cutter
          ref={cutter}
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

// The library page's own splash (.splash in web/src/styles.css), drawn natively from launch until
// the page draws, so the app goes from one to the other with nothing moving. Line heights are
// Roboto's "normal" (1.172em), and the title's margins an h2's 0.83em. `cover` lays it over the
// page while it loads.
function Splash({ cover, children }: { cover?: boolean; children: React.ReactNode }) {
  return (
    <View
      style={[
        cover ? StyleSheet.absoluteFill : { flex: 1, alignSelf: "stretch" },
        { alignItems: "center", justifyContent: "center", padding: 22, backgroundColor: "#191919" },
      ]}
    >
      <Waveform />
      <Text
        style={{
          color: "#fafafa",
          fontSize: 24,
          lineHeight: 28.125,
          fontWeight: "bold",
          marginVertical: 19.92,
          includeFontPadding: false,
        }}
      >
        MyMusic
      </Text>
      {children}
    </View>
  );
}
const note = {
  color: "#fafafa",
  fontSize: 16,
  lineHeight: 18.75,
  includeFontPadding: false,
  textAlign: "center",
} as const;
// The library's AudioLines icon (24-unit grid, 2-unit round-capped strokes) drawn at 54px.
function Waveform() {
  const k = 54 / 24;
  return (
    <View style={{ width: 54, height: 54 }}>
      {[
        [2, 10, 13],
        [6, 6, 17],
        [10, 3, 21],
        [14, 8, 15],
        [18, 5, 18],
        [22, 10, 13],
      ].map(([x, y1, y2]) => (
        <View
          key={x}
          style={{
            position: "absolute",
            left: (x - 1) * k,
            top: (y1 - 1) * k,
            width: 2 * k,
            height: (y2 - y1 + 2) * k,
            borderRadius: k,
            backgroundColor: "#65ffac",
          }}
        />
      ))}
    </View>
  );
}
