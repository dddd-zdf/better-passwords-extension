import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentAutofillForm } from "../../src/agent-autofill-form.ts";

const origin = "https://bank.example";
const page = (fields: string, action = `${origin}/login`) =>
  (document.body.innerHTML = `<form method="post" action="${action}">${fields}</form>`);
const login =
  '<input name="username" autocomplete="username"><input name="password" type="password" autocomplete="current-password"><button>Sign in</button>';
const value = (name: string) => (document.querySelector(`[name="${name}"]`) as HTMLInputElement).value;

beforeEach(() => {
  vi.stubGlobal("location", new URL(origin));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return { width: this.hasAttribute("data-hidden") ? 0 : 200, height: 24 } as DOMRect;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("agentAutofillForm", () => {
  it("is standalone, inspects without writing, and fills without submitting", () => {
    page(login);
    const injected = new Function(`return (${agentAutofillForm.toString()})`)() as typeof agentAutofillForm;
    const submit = vi.fn();
    document.forms[0]?.addEventListener("submit", submit);
    expect(injected(origin)).toBe("password");
    expect(value("username")).toBe("");
    expect(injected(origin, "alice", "dummy", "password")).toBe("filled");
    expect([value("username"), value("password")]).toEqual(["alice", "dummy"]);
    expect(submit).not.toHaveBeenCalled();
  });
  it.each([
    [
      '<input name="username" autocomplete="username"><input name="password" type="password" autocomplete="new-password"><button>Register</button>',
    ],
    [
      '<input name="username" autocomplete="username"><input name="password" type="password"><input type="password"><button>Sign in</button>',
    ],
    ['<input name="password" type="password" autocomplete="current-password" data-hidden><button>Sign in</button>'],
    ['<input name="username" autocomplete="username"><button>Reset password</button>'],
    [
      '<input name="password" type="password" autocomplete="current-password"><button formaction="https://other.example">Sign in</button>',
    ],
    [
      '<input name="username" value="other" autocomplete="username"><input name="password" type="password" autocomplete="current-password"><button>Sign in</button>',
    ],
  ])("refuses unsafe, ambiguous or mismatching forms", (fields) => {
    page(fields);
    expect(agentAutofillForm(origin, "alice", "dummy", "password")).toBe("none");
  });
  it("refuses another origin and cross-origin action", () => {
    page(login);
    expect(agentAutofillForm("https://other.example", "alice", "dummy")).toBe("none");
    page(login, "https://other.example/login");
    expect(agentAutofillForm(origin, "alice", "dummy")).toBe("none");
  });
  it("refuses GET submissions and a conflicting fixed account", () => {
    page(login);
    const form = document.forms[0];
    if (form) form.method = "get";
    expect(agentAutofillForm(origin, "alice", "dummy", "password")).toBe("none");
    page(
      '<input type="hidden" name="username" value="other"><input name="password" type="password" autocomplete="current-password"><button>Sign in</button>',
    );
    expect(agentAutofillForm(origin, "alice", "dummy", "password")).toBe("none");
  });
  it("does not replace an existing password", () => {
    page(login);
    (document.querySelector('[name="password"]') as HTMLInputElement).value = "typed";
    expect(agentAutofillForm(origin, "alice", "dummy", "password")).toBe("none");
    expect(value("password")).toBe("typed");
  });
  it("supports an explicit username-first form without retrieving a password", () => {
    page('<input name="username" autocomplete="username"><button>Continue</button>');
    expect(agentAutofillForm(origin)).toBe("username");
    expect(agentAutofillForm(origin, "alice", null, "username")).toBe("username-filled");
    expect(value("username")).toBe("alice");
    expect(agentAutofillForm(origin, "alice", null, "username")).toBe("none");
  });
  it("refuses a form redirected during the username event", () => {
    page(login);
    document.querySelector('[name="username"]')?.addEventListener("input", () => {
      const form = document.forms[0];
      if (form) form.action = "https://other.example";
    });
    expect(agentAutofillForm(origin, "alice", "dummy", "password")).toBe("none");
    expect(value("password")).toBe("");
  });
});
