/**
 * The deliberately narrow unattended path. A form must be unambiguous, have a same-origin action,
 * and look like sign-in, not registration, reset or payment. No click or submit is ever issued.
 * This function is injected on its own, so it cannot refer to imported helpers.
 */
export type AgentFormResult = "none" | "username" | "password" | "username-filled" | "filled";

export function agentAutofillForm(
  expectedOrigin: string,
  username: string | null = null,
  password: string | null = null,
  expectedStep: "username" | "password" | null = null,
): AgentFormResult {
  if (window !== window.top || location.origin !== expectedOrigin || location.protocol !== "https:") return "none";

  const visible = (el: HTMLElement) => {
    if (!el.isConnected || el.closest("[hidden], [inert], [aria-hidden=true]")) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.opacity) <= 0.05)
        return false;
    }
    return true;
  };
  const tokens = (el: HTMLInputElement) =>
    (el.getAttribute("data-better-passwords-autocomplete") ?? el.autocomplete).toLowerCase().split(/\s+/);
  const names = (el: HTMLInputElement) => [el.name, el.id, el.getAttribute("aria-label") ?? ""].join(" ");
  const accountField = (el: HTMLInputElement) =>
    ["text", "email", "tel"].includes(el.type) &&
    !tokens(el).some((token) => /^(one-time-code|new-password|cc-|address)/.test(token)) &&
    (tokens(el).includes("username") ||
      tokens(el).includes("email") ||
      el.type === "email" ||
      /user.?name|user.?id|login.?id|email|account.?number|card.?number/i.test(names(el)));
  const signIn = /\b(?:sign\s*in|log\s*in|login|sign\s*on)\b/i;
  const next = /\b(?:continue|next)\b/i;
  const notSignIn =
    /\b(?:sign\s*up|register|create\s+(?:an?\s+)?account|reset\s+password|change\s+password|update\s+password|new\s+password|subscribe|checkout|pay\s+now)\b/i;

  const candidates: { user?: HTMLInputElement; pass?: HTMLInputElement; fixed: string[]; form: HTMLFormElement }[] = [];
  for (const form of Array.from(document.forms)) {
    if (!visible(form)) continue;
    let action: URL;
    try {
      action = new URL(form.action || location.href, location.href);
    } catch {
      continue;
    }
    if (action.origin !== expectedOrigin || action.username || action.password) continue;
    const buttons = Array.from(form.querySelectorAll<HTMLElement>("button, input[type=submit]")).filter(visible);
    const labels = buttons.map((el) => (el instanceof HTMLInputElement ? el.value : (el.textContent ?? ""))).join(" ");
    if (notSignIn.test(labels)) continue;
    // Form-action overrides must also stay at the opted-in origin.
    if (
      buttons.some((el) => {
        const override = el.getAttribute("formaction");
        if (!override) return false;
        try {
          return new URL(override, location.href).origin !== expectedOrigin;
        } catch {
          return true;
        }
      })
    )
      continue;
    const all = Array.from(form.elements).filter((el): el is HTMLInputElement => el instanceof HTMLInputElement);
    const passwordFields = all.filter((el) => el.type === "password");
    if (
      passwordFields.length > 1 ||
      all.some((el) => tokens(el).some((token) => /^(new-password|cc-|one-time-code)/.test(token)))
    )
      continue;
    const fixed = all
      .filter(
        (el) => el.type === "hidden" && /^(?:username|user_id|userid|login|login_id|email)$/i.test(el.name) && el.value,
      )
      .map((el) => el.value);
    const pass = passwordFields[0];
    if (pass && (!visible(pass) || pass.disabled || pass.readOnly || /new|confirm|repeat|reset/i.test(names(pass))))
      continue;
    const usernames = all.filter((el) => accountField(el) && visible(el));
    if (usernames.length > 1) continue;
    const user = usernames[0];
    if (user?.disabled) continue;
    if (pass) {
      if (!signIn.test(labels) && !tokens(pass).includes("current-password")) continue;
      if (form.method.toLowerCase() !== "post") continue;
      if (buttons.some((el) => el.getAttribute("formmethod")?.toLowerCase() === "get")) continue;
      // Password-only steps must explicitly identify themselves as current-password sign-ins.
      if (!user && !tokens(pass).includes("current-password")) continue;
      candidates.push({ form, fixed, ...(user ? { user } : {}), pass });
    } else if (user && tokens(user).includes("username") && (signIn.test(labels) || next.test(labels))) {
      candidates.push({ form, fixed, user });
    }
  }
  if (candidates.length !== 1) return "none";
  const candidate = candidates[0];
  if (!candidate) return "none";
  const { user, pass, fixed, form } = candidate;
  const step = pass ? "password" : "username";
  if (expectedStep && step !== expectedStep) return "none";
  if (pass?.value) return "none";
  if (username === null) return step;
  if ((user?.value && user.value !== username) || fixed.some((value) => value !== username)) return "none";
  if (user?.readOnly && user.value !== username) return "none";
  if (pass && !password) return "none";
  if (!pass && (!user || user.readOnly || user.value || !username)) return "none";

  const setValue = (el: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  if (user && !user.value && !user.readOnly && username) setValue(user, username);
  if (pass && password) {
    // The page may replace fields in response to the username's input event.
    if (
      location.origin !== expectedOrigin ||
      !visible(pass) ||
      pass.value ||
      pass.disabled ||
      pass.readOnly ||
      pass.form !== form ||
      new URL(form.action).origin !== expectedOrigin ||
      form.method.toLowerCase() !== "post" ||
      (user !== undefined && user.value !== username)
    )
      return "none";
    setValue(pass, password);
    return "filled";
  }
  return "username-filled";
}
