# Aadaya Desk | ಆದಾಯ

A Kannada-first work queue for officers handling income certificate applications in Tumakuru, Karnataka. Nadakacheri operators forward applications and supporting documents to field officers for verification. The Deputy Tahsildar can sign income certificates after verification. When applications and field notes move separately, officers can lose time finding the next case or reconstructing why it was returned.

The workflow follows [Tumakuru district's income certificate service description](https://tumkur.nic.in/en/service/apply-for-income-certificate/). The field stage combines work handled by the Village Accountant and Revenue Inspector. The demo starts with applications already received and ends when a decision is recorded. It uses fictional records, illustrative attachment lists, and internal queue targets. Certificate generation, digital signatures, appeals, and Nadakacheri integration are outside the demo.

| Stage | Officer action | Assistance |
| --- | --- | --- |
| ದಾಖಲೆ ಪರಿಶೀಲನೆ | Check the recorded attachments, record a note, and forward or return the case. | Point out missing attachments and draft a clarification question. |
| ಕ್ಷೇತ್ರ ಪರಿಶೀಲನೆ | Verify income evidence and record field findings before forwarding or returning the case. | Draft questions about the declared amount and source of income. |
| ಅಂತಿಮ ನಿರ್ಧಾರ | Review the case and record a reason to approve, reject, or return it. | Summarize recorded evidence and flag unresolved points. |

Returned cases can be reopened at intake after the officer has checked the corrected evidence outside the demo. Each transition records the stage actor, timestamp, and officer note. Approvals and rejections close the case. The queue sorts open cases by internal due date and flags cases due within 24 hours.

## Run locally

Use Node.js 22.13 or later in the Node 22 release line. There are no package dependencies.

```sh
npm test
npm start
```

Open http://localhost:3000. Kannada is the default. Use **English** in the header to switch the interface and assistance. The browser remembers the choice, and officer notes keep their original wording.

| Demo login | Value |
| --- | --- |
| Email | officer@aadaya.demo |
| Password | Aadaya-demo-2026 |

Try returning INC-1042 at intake, advancing INC-1043 from field verification, and deciding INC-1044. To test all three stages with the same case, start with INC-1045. Use a short note for each action and check the history. Signing out starts a fresh workspace at the next login.

For Groq suggestions, create a local `.env` containing `GROQ_API_KEY`. The default model is `openai/gpt-oss-120b`. Set `GROQ_MODEL` to override it with another [Groq Chat Completions model](https://console.groq.com/docs/models). Start with `node --env-file=.env server.mjs`. Without a key the application shows stage-specific checklists. It also falls back to a checklist when the provider times out or fails. Model output appears as advice and has no write access. The model receives fictional case evidence and officer notes. Use fictional notes during the demo.

## Role-based handoff demo

Use the same browser for each sign-in so the next officer opens the same fictional cases. All three accounts use the demo password above.

| Account | Case actions |
| --- | --- |
| `intake@aadaya.demo` | Advance intake cases, return them, and reopen returned cases. |
| `field@aadaya.demo` | Advance or return cases in field verification. |
| `decision@aadaya.demo` | Approve, reject, or return cases awaiting a final decision. |

Sign in as intake and forward `INC-1045`. Sign out, sign in as field, and forward the same case. Sign out again, sign in as the deciding officer, and approve it. The history shows the fictional officer and role for each action. A separate browser profile starts with fresh cases. The `officer@aadaya.demo` account runs the one-login walkthrough in its own workspace.

## Technical decisions

See [Architecture](ARCHITECTURE.md) for the system diagram, case flow, storage, API, and Groq request path.

- A responsive Kannada UI runs without a client framework or third-party front-end requests. It shows priority, case details, actions, and history on one screen.
- Node handles sessions, workflow validation, and provider calls. Signed HTTP-only cookies isolate reviewers’ copies of the seed cases. The one-login demo plays all stages, and the role-based demo enforces a separate officer for each stage.
- SQLite stores a case snapshot and its history together in one row. The server checks the record version before writing, so two tabs cannot silently overwrite each other's notes. Deploy with one app instance and a persistent volume.
- Stage-specific prompts use only case evidence and prohibit decision recommendations. The officer writes the reason and explicitly selects a transition.

## Deployment

Deploy one Docker web service from this repository. The image includes the Node 22 runtime, and the app serves the UI and API from the same origin. The container starts without a dependency install or a frontend build.

| Host setting | Value |
| --- | --- |
| Health check path | `/healthz` |
| Persistent volume mount | `/data`, writable by UID 1000 |
| Database | `DB_PATH=/data/desk.sqlite` (image default) |
| Port | Use the host-provided `PORT`. The image defaults to 3000. |
| HTTPS sessions | `SECURE_COOKIE=1` and a stable, random `SESSION_SECRET` |
| Groq | Set `GROQ_API_KEY` as a server-side secret and optionally set `GROQ_MODEL`. |
| Demo login | Use the documented credentials or set `DEMO_PASSWORD` and share the configured value. |

For Render, select the Docker runtime and attach a [persistent disk](https://render.com/docs/disks). After deployment, check `/healthz`, sign in, advance a case, and reload it after a service restart. Check one Groq suggestion in each stage with the hosted key. The public demo credentials are for synthetic data.

### Keeping the free demo awake

The [Render keepalive workflow](.github/workflows/render-keepalive.yml) calls `/healthz` every 10 minutes from GitHub Actions. Run it manually from the repository's Actions tab to verify the endpoint. Scheduled runs can be delayed. The check consumes no Groq requests, and an awake service still consumes Render workspace instance hours. Disable the workflow from the Actions tab when the review period ends.

## Measuring impact

Pilot with intake operators, field officers, and signing officers. Observe them completing comparable fictional cases on a phone and a desktop, then compare a limited real pilot with a baseline from the same office. Compare median officer handling time per stage, share of cases past the internal target, and share returned a second time for the same issue. Review a sample of decisions for evidence completeness and audit a sample of AI suggestions for unsupported claims and useful corrections. Segment results by stage and device. The queue should reduce time spent finding urgent cases, while the case history and structured handoffs should reduce repeated clarification. Treat those as hypotheses until measured.
