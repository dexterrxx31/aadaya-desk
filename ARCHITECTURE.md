# Aadaya Desk architecture

Aadaya Desk is a Kannada-first work queue for income certificate applications in Tumakuru. It models the handoff from a Nadakacheri operator to field verification by the Village Accountant or Revenue Inspector, then to a Deputy Tahsildar for a decision. The demo starts with fictional applications already received and records decisions, notes, and timestamps. Its due dates are internal demo targets. [Tumakuru district income certificate service](https://tumkur.nic.in/en/service/apply-for-income-certificate/)

## System layout

```mermaid
flowchart LR
  Browser["Officer browser: Kannada HTML, CSS, JS"]
  App["Node.js 22: UI, JSON API, sessions"]
  Workflow["Workflow rules and checklists"]
  DB[("SQLite: case state and history")]
  Groq["Groq Chat Completions"]
  Browser <-->|"Same origin and signed cookie"| App
  App --> Workflow
  App <-->|"Read and update cases"| DB
  App -->|"Stage prompt and fictional case evidence"| Groq
  Groq -->|"Kannada advice"| App
```

One Node process serves the static UI and the API from the same origin. The browser uses standard HTML, CSS, and JavaScript. The server uses built-in Node modules for HTTP, cookie signing, and SQLite. There is no package install or frontend build. Docker packages the runtime and files for a single-instance deployment.

| File | Responsibility |
| --- | --- |
| [public/index.html](public/index.html), [public/style.css](public/style.css), [public/app.js](public/app.js) | Kannada sign-in, responsive queue, search and status filters, case details, actions, and history. |
| [public/language.js](public/language.js) | English labels and fictional case translations. The browser stores the display preference locally. |
| [server.mjs](server.mjs) | Static assets, JSON routes, cookie validation, fictional case setup, SQLite writes, and health checks. |
| [workflow.mjs](workflow.mjs) | Allowed transitions, note validation, and stage-specific Kannada checklists. |
| [assist.mjs](assist.mjs) | Stage prompts, Groq request, timeout, and fallback. |
| [server.test.mjs](server.test.mjs), [assist.test.mjs](assist.test.mjs) | HTTP workflow tests and mocked Groq tests. |
| [Dockerfile](Dockerfile) | Node 22 Linux image, non-root runtime, and SQLite path. |

## Case flow

| Stage | Officer work | Available actions | AI assistance |
| --- | --- | --- | --- |
| 0. Document review | Compare available attachments with the application and record a note. | Advance to field verification or return. | Identify missing listed attachments and draft a clarification question. |
| 1. Field verification | Check the declared annual income and source, then record the findings. | Advance to final review or return. | Draft two questions for checking the declared income and source. |
| 2. Final review | Read the field findings and record the decision reason. | Approve, reject, or return. | Summarize the verification note and flag an unresolved point if present. |

The queue puts open cases first and orders them by due date. It flags overdue cases and cases due within 24 hours. The case view shows the stage, declared annual income, attachment availability, and history. Dates display in the Asia/Kolkata time zone.

Returning a case preserves its current stage in the case record and adds a history entry. Once the officer has checked the corrected evidence outside the demo, reopening sends the case back to stage 0. Approved and rejected cases are closed. The one-login demo can act at all stages and uses stage actor labels. The [role-based walkthrough](README.md#role-based-handoff-demo) uses three fictional officer identities and records the active identity and role for each action.

## Sessions, storage, and updates

The first successful sign-in in a fresh browser session creates a random workspace token and seeds five fictional cases. The server signs the token with HMAC-SHA256. The cookie is HTTP-only and uses SameSite Strict. Set `SECURE_COOKIE=1` on an HTTPS host. Sign-out clears the browser cookie, and a fresh sign-in seeds another workspace. Existing rows remain in SQLite.

Role sign-ins use a separate signed workspace cookie and a signed identity token. The server keeps the identity session in memory and binds it to the workspace token. Sign-out revokes the identity session and preserves the role workspace cookie for the next officer. Only the current stage owner may act or request AI help. Intake owns returned cases for reopening. Officers can read all cases in their role workspace. A process restart requires a new officer sign-in. The accounts share a demo password, and the workspace models a reviewer session with fictional records.

The `cases` table has a composite primary key of `(workspace, id)` and a JSON `data` column. Each snapshot contains the applicant name and village, submission and due timestamps, declared annual income and source, attachment availability, stage, status, version, and history. Each history entry contains a timestamp, action label, stage actor, and note.

Every case request is scoped to the signed workspace. A transition submits the case version, action, and officer note. The server checks the version, validates the action and note, then saves the new stage or status, incremented version, and appended history together in one row. A stale version returns HTTP 409. The current design relies on a single Node process for the synchronous read, check, and write.

## HTTP API

| Method and path | Purpose |
| --- | --- |
| `GET /` | Serve the officer UI. |
| `GET /healthz` | Read the SQLite cases table and return service health. No session required. |
| `POST /api/login` | Accept JSON with `email` and `password` and set the signed cookie. |
| `POST /api/logout` | Clear the session cookie. |
| `GET /api/session` | Identify the current fictional officer, if signed in through the role-based mode. |
| `GET /api/cases` | List cases in the current workspace with stage ownership and permissions for the signed-in officer. |
| `POST /api/cases/:id/assist` | Request advice using the stored case. Send an empty JSON object. |
| `POST /api/cases/:id/action` | Accept `action`, `version`, and `note`, then return the updated case. |

Valid action names are `next`, `return`, `resume`, `approve`, and `reject`. POSTs require JSON. Unauthenticated case requests return 401, forbidden role actions return 403, unknown cases return 404, and invalid transitions or missing notes return 400. Notes must contain non-whitespace text and are limited to 1,500 characters.

## Groq request path

When the officer requests help, the server selects the prompt for the current stage and sends the declared annual income, income source, attachment flags, and history notes to Groq. Applicant names and villages are omitted from the structured payload. Officers should use fictional notes because free-text notes are sent to the provider.

The default model is `openai/gpt-oss-120b`. The prompt requests short plain text in the officer’s selected language, tells the model to flag missing evidence, and forbids approval or rejection recommendations. The UI renders advice as text. The assistance route has no case write path. The officer submits decisions through the action route.

The server returns `ai` for a model response, `checklist` when no key is configured, and `fallback` with the stage checklist if Groq fails, produces no text, or exceeds the eight-second request timeout.

## Running and verifying the project

Use the [README](README.md#run-locally) for setup, demo credentials, and example cases. The [deployment settings](README.md#deployment) cover `PORT`, a stable `SESSION_SECRET`, `SECURE_COOKIE`, `GROQ_API_KEY`, and the writable volume mounted at `/data`. The key belongs in local `.env` or in the host's server-side secrets.

Run `npm test` to check the API, session isolation, stale writes, transition rules, prompt selection, and fallback. For a deployment check, use a fresh session to sign in, request one Kannada suggestion per stage, and exercise approval, rejection, return, and reopen. Replace or restart the container while keeping the volume and session secret, then verify the saved case and history.

The demo records decisions for seeded cases. Citizen submission, file uploads, digital signatures, certificate issuance, appeals, and Nadakacheri integration are outside its scope. Separate staff identities, role-based authorization, and workspace retention would be needed for an operational deployment. The [README impact plan](README.md#measuring-impact) describes how to test handling time, repeat returns, and AI suggestion quality with officers.
