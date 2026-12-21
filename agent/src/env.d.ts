/// <reference types="vite/client" />

// @crxjs/vite-plugin resolves `?script` imports to the output path of a
// bundled content script, suitable for chrome.scripting.executeScript().
declare module "*?script" {
  const scriptPath: string;
  export default scriptPath;
}
