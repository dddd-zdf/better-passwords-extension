// Verification codes: finding Apple's (see AppleAccount), and listing them as the extension's pages
// see them: which account and site, never the digits. The helper withholds those until Touch ID
// anyway (see docs/protocol.md), and a fill always asks it for the code current at that moment.

import { type ApplePasswordsClient, type Login, type OneTimeCode, siteHost } from "@app/protocol";
import type { OneTimeCodeView } from "../messages.ts";

/** The lookup address stays in the background and is rediscovered before every fill. */
type LocatedCode = OneTimeCode & { lookupURL?: string };

/** On Windows, supplement the site's results with a search for each missing account. */
export async function findOneTimeCodes(
  client: Pick<ApplePasswordsClient, "getOneTimeCodes" | "searchOneTimeCodes">,
  frameURLs: string[],
  tab: { tabId: number; frameId?: number },
  windows: boolean,
  logins: () => Promise<Login[]>,
): Promise<LocatedCode[]> {
  const { codes } = await client.getOneTimeCodes(frameURLs, tab);
  if (!windows) return codes;
  const found: LocatedCode[] = [...codes];
  const page = frameURLs.length === 1 && frameURLs[0] ? new URL(frameURLs[0]) : undefined;
  const accounts = new Map<string, Set<string>>();
  const saved = codes.length ? await logins().catch(() => []) : await logins();
  for (const { username, sites } of saved) {
    if (!username) continue;
    const alternatives = accounts.get(username) ?? new Set<string>();
    accounts.set(username, alternatives);
    // Apple also offers related sites. Only an explicit match on this very entry
    // can associate another saved host with the current HTTPS page.
    const hosts = sites.map(siteHost);
    if (page?.protocol !== "https:" || !hosts.includes(page.hostname)) continue;
    for (const host of hosts) if (host && host !== page.hostname) alternatives.add(host);
  }
  for (const [username, alternatives] of accounts) {
    if (found.some((code) => code.username === username && code.source === "totp")) continue;
    const direct = await client.searchOneTimeCodes(frameURLs, tab, username).catch(() => undefined);
    if (!direct) continue;
    const matching = direct.codes.filter((code) => code.username === username);
    found.push(...matching);
    if (matching.some((code) => code.source === "totp")) continue;
    for (const host of alternatives) {
      const lookupURL = `https://${host}/`;
      const result = await client.searchOneTimeCodes([lookupURL], tab, username).catch(() => undefined);
      if (!result) continue;
      for (const code of result.codes) {
        if (code.source === "totp" && code.username === username && siteHost(code.domain) === host) {
          found.push({ ...code, lookupURL });
        }
      }
    }
  }
  return found;
}

/** Names a code across requests; the background lists the codes again to find it. */
export function oneTimeCodeId(code: Pick<OneTimeCode, "source" | "username" | "domain">): string {
  return JSON.stringify([code.source, code.username, code.domain]);
}

/** The codes to offer (`id` names each), the account just signed in with first, each one once. */
export function oneTimeCodeViews<T extends OneTimeCodeView>(
  codes: readonly T[],
  signedInAs?: string,
): OneTimeCodeView[] {
  const seen = new Set<string>();
  const views: OneTimeCodeView[] = [];
  for (const code of codes) {
    const { id } = code;
    if (seen.has(id)) continue;
    seen.add(id);
    views.push({ id, username: code.username, domain: code.domain });
  }
  const current = signedInAs?.toLowerCase();
  if (!current) return views;
  const first = views.filter((view) => view.username.toLowerCase() === current);
  return [...first, ...views.filter((view) => !first.includes(view))];
}
