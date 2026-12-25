import type { LoginRef } from "../accounts/registry.ts";
import type { Credential } from "../accounts/types.ts";
import type { AgentFormResult } from "../agent-autofill-form.ts";

export function agentOrigin(raw: string | undefined): string | undefined {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export interface AgentAutofillDeps {
  permitted(tabId: number, origin: string): Promise<boolean>;
  logins(tabId: number, page: URL): Promise<LoginRef[]>;
  credential(tabId: number, page: URL, ref: string): Promise<Credential>;
  form(
    tabId: number,
    origin: string,
    username?: string,
    password?: string,
    step?: "username" | "password",
  ): Promise<AgentFormResult>;
}

/** Never returns a credential to its caller: the only value is a non-secret result. */
export class AgentAutofill {
  readonly #busy = new Set<number>();
  constructor(private readonly deps: AgentAutofillDeps) {}

  async run(tabId: number, raw: string, frameId: number): Promise<AgentFormResult> {
    const origin = agentOrigin(raw);
    if (frameId !== 0 || !origin || this.#busy.has(tabId)) return "none";
    this.#busy.add(tabId);
    try {
      if (!(await this.deps.permitted(tabId, origin))) return "none";
      const step = await this.deps.form(tabId, origin);
      if (step !== "username" && step !== "password") return "none";
      const page = new URL(raw);
      // No inferred matches from parent domains, sibling domains or providers that have no site.
      const logins = (await this.deps.logins(tabId, page)).filter(
        (login) => !login.elsewhere && login.site === page.hostname,
      );
      if (logins.length !== 1 || !logins[0]?.username) return "none";
      const login = logins[0];
      if (!(await this.deps.permitted(tabId, origin))) return "none";
      const credential = step === "password" ? await this.deps.credential(tabId, page, login.ref) : undefined;
      if (credential && (credential.username !== login.username || !credential.password)) return "none";
      if (!(await this.deps.permitted(tabId, origin))) return "none";
      return await this.deps.form(tabId, origin, login.username, credential?.password, step);
    } catch {
      return "none";
    } finally {
      this.#busy.delete(tabId);
    }
  }
}
