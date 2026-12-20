import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
// @ts-expect-error The local FFmpeg bridge runs only on the dev server.
import { api } from "./cutter/bridge.mjs";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  server: {
    host: "127.0.0.1",
    cors: false,
    proxy: {
      "/api/": {
        target: `http://${loadEnv(mode, ".", "").PHONE_IP || "127.0.0.1"}:18745`,
        changeOrigin: true,
        headers: { "x-music": loadEnv(mode, ".", "").TOKEN },
        configure(proxy) {
          proxy.on("proxyReq", (req, incoming) => {
            // The dev directory links to localhost, so accept it as well as 127.0.0.1.
            const host = incoming.headers.host;
            if (
              (host !== "127.0.0.1:3027" && host !== "localhost:3027") ||
              (incoming.headers["sec-fetch-site"] &&
                incoming.headers["sec-fetch-site"] !== "same-origin") ||
              (incoming.method === "POST" && incoming.headers.origin !== `http://${host}`)
            )
              req.removeHeader("x-music");
          });
        },
      },
    },
  },
  plugins: [
    {
      name: "audio-cutter",
      configureServer(server) {
        server.middlewares.use(api);
        server.middlewares.use("/cutter.html", (_req, res) => {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(readFileSync("public/cutter.html"));
        });
      },
    },
    tanstackStart(),
    react(),
  ],
}));
