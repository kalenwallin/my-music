// Bundle the same editor for an offline WebView. Metro only sees mobile/.
const web = process.argv.includes("--web");
const result = await Bun.build({
  entrypoints: [web ? "./src/web.jsx" : "./src/mobile.jsx"],
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!result.success) throw new AggregateError(result.logs);
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${await Bun.file("src/style.css").text()}</style></head><body><div id="app"></div><script>${(await result.outputs[0].text()).replaceAll(/<\/script/gi, "<\\/script")}</script></body></html>`;
if (web) await Bun.write("../public/cutter.html", html);
else {
  await Bun.write("../../mobile/editor.generated.js", "export default " + JSON.stringify(html));
  await Bun.write("../../mobile/audio.generated.js", Bun.file("src/audio.mjs"));
}
