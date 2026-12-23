import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "wxt";
import { DISPLAY_NAME, EXTENSION_PUBLIC_KEY, FILL_MATCHES, FIREFOX_EXTENSION_ID } from "./src/config.ts";

const EXTENSION_CSP =
  // wasm: Argon2id, for Bitwarden accounts that derive their key with it (hash-wasm)
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; img-src 'self' data:; " +
  // iCloud for Hide My Email; Bitwarden's servers, which may be self-hosted anywhere (on a home
  // network, over plain http). `script-src` is what keeps other code out of the extension.
  "connect-src 'self' https: http:; " +
  "frame-src 'self' betterpasswords:";

// Give the Windows fork its own Chrome ID so it can be loaded beside the store build.
const windowsPairingFork = process.env.WXT_WINDOWS_PAIRING_FORK === "1";
const windowsPairingPublicKey =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAo81NFjus8TfSZi9/HOk8StyA4+/Es7+yymeewkRjraO67Bc8oTZVwTsH4c8rnuT4/48yM70B0vkseHVXWuQnp0Xyi2JcZyR/Nao64ZFzyRKPCE7YiTUf+3I45c38AR2Zzea/cQ8359nLsHxwqGuA09c4Od+ixTkE12JggEDhSqGJrvQNNKA/dUMdo+tYf3nH15y5q7+voXgNLveYJ/i0hkee9DGT0YmYCdb2tHqHW9AuEUFxc/ytBiR3YMacXKRS54Le94W4TK2GZmQXU1LoGSEVW347iC8g4/5OIaQWgXMfaEqFoCZoc3gTAChko8KPi3OOad0yJqpo/3Bsu1j7awIDAQAB";

export default defineConfig({
  outDirTemplate: `{{browser}}-mv{{manifestVersion}}{{modeSuffix}}${windowsPairingFork ? "-windows-pairing" : ""}`,
  hooks: {
    // The GitHub ZIP keeps the identity field so unpacked installs get the store's ID, which
    // native messaging allows. Chrome rejects that field in store uploads, so the store gets a
    // copy without it in .output/store, outside the release's asset glob.
    "zip:extension:done": async (wxt, zipPath) => {
      if (wxt.config.browser !== "chrome") return;
      const path = join(wxt.config.outDir, "manifest.json");
      const manifest = JSON.parse(await readFile(path, "utf8"));
      const { key, ...storeManifest } = manifest;
      const storeZip = join(dirname(zipPath), "store", basename(zipPath));
      await mkdir(dirname(storeZip), { recursive: true });
      await rm(storeZip, { force: true });
      await writeFile(path, JSON.stringify(storeManifest));
      try {
        execFileSync("zip", ["-qrX", storeZip, "."], { cwd: wxt.config.outDir });
      } finally {
        await writeFile(path, JSON.stringify({ ...manifest, key }));
      }
    },
  },
  zip: {
    artifactTemplate: "better-passwords-{{packageVersion}}-{{browser}}.zip",
    sourcesTemplate: "better-passwords-{{packageVersion}}-sources.zip",
    // Reviewers need the workspace protocol package and root lockfile to reproduce the build.
    sourcesRoot: fileURLToPath(new URL("../../", import.meta.url)),
    includeSources: [
      "package.json",
      "bun.lock",
      "tsconfig.base.json",
      "README.md",
      "CONTRIBUTING.md",
      "LICENSE",
      "NOTICE",
      "PRIVACY.md",
      "SECURITY.md",
      "biome.json",
      "lefthook.yml",
      "commitlint.config.js",
      "vitest.config.ts",
      "apps/extension/**",
      "apps/companion-windows/**",
      "packages/**",
      "scripts/**",
      "docs/**",
    ],
    excludeSources: [
      "**/.output/**",
      "**/.wxt/**",
      "**/node_modules/**",
      "**/test-results/**",
      "**/playwright-report/**",
    ],
  },
  // Firefox too, where it lets the user choose which sites the extension may access (#69)
  manifestVersion: 3,
  manifest: ({ browser }) => {
    const isWindowsPairingFork = windowsPairingFork && browser === "chrome";
    return {
      // the stores' title and summary, in the browser's language (public/_locales). Other password
      // managers go in the description, never the name (their trademark rules).
      name: isWindowsPairingFork
        ? "Better Passwords - Windows pairing"
        : browser === "firefox"
          ? "__MSG_store_title_firefox__"
          : "__MSG_store_title__",
      short_name: DISPLAY_NAME,
      description: "__MSG_store_summary__",
      default_locale: "en",
      permissions: [
        "nativeMessaging",
        "storage",
        "alarms",
        "idle",
        "activeTab",
        ...(isWindowsPairingFork ? ["debugger"] : []),
        "scripting",
        // while Hide My Email is on, sets icloud.com's Origin on our own requests to iCloud
        "declarativeNetRequestWithHostAccess",
        // Chromium: clears a copied password from the clipboard, from an offscreen document
        // (src/clipboard.ts). clipboardWrite shows a warning ("Modify data you copy and paste"), so
        // adding it in 2.4.0 disabled the extension on update until the user accepted it (#64).
        ...(browser === "firefox" ? [] : ["offscreen", "clipboardWrite"]),
        // Chromium: an open lock on the toolbar icon on local http sign-in pages, checked by the
        // browser without running there (src/background/toolbar-hint.ts). No warning when installing.
        ...(browser === "firefox" ? [] : ["declarativeContent"]),
      ],
      // the inline menu reads the page's URL and runs on login pages
      host_permissions: FILL_MATCHES,
      // a self-hosted Bitwarden server on plain http, asked for (that server only) when signing in
      optional_host_permissions: ["http://*/*"],
      // privacy: turns the browser's own password manager off, asked for then (src/browser-passwords.ts).
      // Firefox's clipboardWrite: clears a copied password, asked for on the first copy (src/clipboard.ts)
      optional_permissions: ["privacy", ...(browser === "firefox" ? ["clipboardWrite"] : [])],
      // Chromium: reachable only at a per-session URL, so pages can't load (or probe for) the menu
      web_accessible_resources: [
        {
          // the inline menu, the card asking to save a login, and the one offering passkeys
          resources: ["menu.html", "save.html", "passkey.html"],
          // and the local http hosts the user allows filling on (docs/local-http.md), which can't be
          // listed ahead; a page can't find the menu's per-session URL, nor use a copy (see access.ts)
          matches: ["https://*/*", "http://*/*"],
          ...(browser === "firefox" ? {} : { use_dynamic_url: true }),
        },
      ],
      action: { default_title: DISPLAY_NAME },
      // Extension pages and the worker load only our own code: no remote, inline or eval'd scripts.
      content_security_policy: { extension_pages: EXTENSION_CSP },
      ...(browser === "firefox"
        ? {
            browser_specific_settings: {
              gecko: {
                id: FIREFOX_EXTENSION_ID,
                strict_min_version: "142.0",
                // Mozilla's transmission rules include the local native password helper. Bitwarden
                // gets the same two: the account's email and password hash, tokens and the
                // encrypted vault (authentication), and saved logins' site addresses (browsing).
                // The optional ones are Hide My Email's, asked for when it's turned on; websiteContent
                // is also asked for when the user first reports a page (src/report/consent.ts).
                data_collection_permissions: {
                  required: ["authenticationInfo", "browsingActivity"],
                  optional: ["personallyIdentifyingInfo", "websiteContent"],
                },
              },
            },
          }
        : { key: isWindowsPairingFork ? windowsPairingPublicKey : EXTENSION_PUBLIC_KEY }),
    };
  },
});
