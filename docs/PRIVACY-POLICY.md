# Privacy policy (sample)

> This is a template for whoever operates an instance of Lienzo, not legal advice. Replace the bracketed
> parts, have it reviewed for your jurisdiction, and make sure it matches what your instance really does.

**Controller:** [name, address, contact email]. **Last updated:** [date].

## What we collect and why

| Data                                                                                                 | Why                                                 | Legal basis (GDPR)               |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------- |
| Email address, display name                                                                          | Create and identify your account, show who edits    | Contract (Art. 6.1.b)            |
| Password                                                                                             | Sign you in. Stored only as an argon2id hash        | Contract                         |
| Boards, objects, versions you create                                                                 | Provide the service you asked for                   | Contract                         |
| Role in each board, invitations                                                                      | Control who may see or edit a board                 | Contract                         |
| IP address and security events (sign-in, failed attempts, token reuse, invitations, export, erasure) | Protect accounts and the service, investigate abuse | Legitimate interest (Art. 6.1.f) |
| Server logs (request metadata, IP)                                                                   | Operate and secure the service                      | Legitimate interest              |

We do not collect board content in logs, use analytics, advertising or tracking, and do not sell data.

## Cookies and browser storage

Only strictly necessary cookies, so no consent banner is required: a short-lived access token and a
refresh token, both `HttpOnly`, `Secure` and `SameSite=Strict`, used only to keep you signed in. Nothing is
kept in `localStorage` or `sessionStorage`.

## Who can see your data

Members of a board see its content and the names of the people connected. Board owners see the members
list. [Hosting provider] processes the data on our behalf in [country/region]. No other recipients.

## How long we keep it

- Account and boards: until you delete them.
- Refresh tokens: until they expire or you sign out.
- Security events and logs: [retention period, for example 12 months]. The software does not purge them
  automatically; the operator must do so.
- Backups: [period], after which deleted data disappears from them as well.

## Your rights

In **Tableros > Tu cuenta** you can **download your data** (account, boards, security events, as JSON) and
**delete your account**. Deletion removes your user, your sessions and the boards you own immediately; boards
you only belong to remain for their other members. For rectification, restriction, objection or any
question write to [contact]. You can complain to your data protection authority ([for example, the AEPD in
Spain]).

## Security

Passwords are hashed, traffic uses HTTPS, access is checked on the server for every request, and the
source code documents its controls in `docs/SECURITY-CONTROLS.md`. To report a vulnerability see
`SECURITY.md`.

## Changes

We will update this page and the date above when practices change.
