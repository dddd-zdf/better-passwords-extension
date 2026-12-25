import { describe, expect, it, vi } from "vitest";
import type { LoginRef } from "../../src/accounts/registry.ts";
import type { AgentAutofillDeps } from "../../src/background/agent-autofill.ts";
import { AgentAutofill, agentOrigin } from "../../src/background/agent-autofill.ts";

const origin = "https://bank.example";
const login: LoginRef = { ref: "test-ref", account: "test", username: "alice", site: "bank.example" };
function harness(overrides: Partial<AgentAutofillDeps> = {}) {
  const deps = {
    permitted: vi.fn<AgentAutofillDeps["permitted"]>().mockResolvedValue(true),
    logins: vi.fn<AgentAutofillDeps["logins"]>().mockResolvedValue([login]),
    credential: vi.fn<AgentAutofillDeps["credential"]>().mockResolvedValue({ username: "alice", password: "dummy" }),
    form: vi.fn<AgentAutofillDeps["form"]>().mockResolvedValueOnce("password").mockResolvedValueOnce("filled"),
    ...overrides,
  };
  return { agent: new AgentAutofill(deps), deps };
}

describe("AgentAutofill", () => {
  it("uses the exact origin and returns only a result", async () => {
    const { agent, deps } = harness();
    expect(await agent.run(1, `${origin}/login`, 0)).toBe("filled");
    expect(deps.form).toHaveBeenLastCalledWith(1, origin, "alice", "dummy", "password");
    expect(deps.permitted).toHaveBeenCalledTimes(3);
  });
  it("never reads credentials if not permitted, a subframe, or HTTP", async () => {
    const { agent, deps } = harness({ permitted: vi.fn().mockResolvedValue(false) });
    for (const [url, frame] of [
      [origin, 0],
      [origin, 2],
      ["http://bank.example", 0],
    ] as const) {
      expect(await agent.run(1, url, frame)).toBe("none");
    }
    expect(deps.logins).not.toHaveBeenCalled();
    expect(deps.credential).not.toHaveBeenCalled();
  });
  it.each([
    [login, { ...login, ref: "second" }],
    [{ ...login, site: "example" }],
    [{ ...login, elsewhere: true as const }],
    [],
  ])("refuses multiple, related or absent logins", async (...rows) => {
    const { agent, deps } = harness({ logins: vi.fn().mockResolvedValue(rows) });
    expect(await agent.run(1, origin, 0)).toBe("none");
    expect(deps.credential).not.toHaveBeenCalled();
  });
  it("doesn't retrieve a password for a username-only form", async () => {
    const { agent, deps } = harness({
      form: vi.fn().mockResolvedValueOnce("username").mockResolvedValueOnce("username-filled"),
    });
    expect(await agent.run(1, origin, 0)).toBe("username-filled");
    expect(deps.credential).not.toHaveBeenCalled();
  });
  it("checks permissions again after retrieving a credential", async () => {
    const { agent, deps } = harness({
      permitted: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false),
    });
    expect(await agent.run(1, origin, 0)).toBe("none");
    expect(deps.form).toHaveBeenCalledTimes(1);
  });
  it("does not fill if credential lookup is refused or the username changed", async () => {
    for (const credential of [
      vi.fn().mockRejectedValue(new Error("locked")),
      vi.fn().mockResolvedValue({ username: "other", password: "dummy" }),
    ]) {
      const { agent, deps } = harness({ credential });
      expect(await agent.run(1, origin, 0)).toBe("none");
      expect(deps.form).toHaveBeenCalledTimes(1);
    }
  });
  it("normalizes only HTTPS origins", () => {
    expect(agentOrigin(`${origin}/login`)).toBe(origin);
    expect(agentOrigin("http://bank.example")).toBeUndefined();
    expect(agentOrigin("https://alice@bank.example")).toBeUndefined();
  });
});
