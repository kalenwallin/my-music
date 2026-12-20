import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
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
            if (
              incoming.headers.host !== "127.0.0.1:3027" ||
              (incoming.headers["sec-fetch-site"] &&
                incoming.headers["sec-fetch-site"] !== "same-origin") ||
              (incoming.method === "POST" && incoming.headers.origin !== "http://127.0.0.1:3027")
            )
              req.removeHeader("x-music");
          });
        },
      },
    },
  },
  plugins: [tanstackStart(), react()],
}));
