import { fileURLToPath } from "node:url";

// The plugin under test. Set EASYNEWS_PLUGIN to run the same tests against
// another copy of the plugin file.
export const PLUGIN_PATH: string =
  process.env.EASYNEWS_PLUGIN ?? fileURLToPath(new URL("../../src/plugin.ts", import.meta.url));
