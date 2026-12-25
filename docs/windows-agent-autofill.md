# Agent autofill in the Windows pairing fork

This is separate from upstream Better Passwords and the proposed bp-agent CLI. It uses Better
Passwords' existing unlocked vault and the Windows fork's existing debugger attachment detection.
There are no new permissions, external services, secrets, native-host registrations or agent tokens.

## Use

1. Open the site's real HTTPS login page.
2. Open the Better Passwords toolbar popup. Under **Agent autofill**, choose **Allow on this site**
   and confirm the exact origin. The feature is off for every site by default.
3. When the browser agent controls a tab on that origin, the extension fills a recognized sign-in
   form if there is exactly one saved login for that hostname among unlocked providers. The agent
   still has to submit the form. If the vault is locked, unlock it in the usual way. Any site's MFA
   remains unchanged.
4. Turn off the site's switch in its popup, or remove it from the list on another tab.

The first version deliberately does not fill cross-origin frames, related-domain credentials,
ambiguous accounts, payment/OTP fields, signup/reset forms, non-HTTPS pages, filled passwords,
or password forms that submit using GET. Unrecognized login forms remain manual. Username-first
steps must identify the username explicitly. An ordinary browsing tab still behaves as before.
The feature uses Chrome's existing debugger-attached metadata, which also includes DevTools,
not a cryptographic proof of agent identity.

## Security

The background verifies the approved origin, current top-level tab, attached debugger and
unlocked vault before it retrieves a credential and again before asking Chrome to write it.
The in-page fill checks the origin and form a second time, and never submits it. The request
response contains a result, not a secret. Only the extension's toolbar can change the allowlist.

An agent that can script an allowed website may be able to read fields after a fill. That is why
the permission is explicit, narrowly scoped and revocable, not a global automatic-fill switch.
Never enable an origin you do not intend to allow the agent to use.

Build with the existing Windows fork configuration, e.g. WXT_WINDOWS_PAIRING_FORK=1 and
the extension build script. Tests use dummy credentials, not the owner's iCloud vault.
