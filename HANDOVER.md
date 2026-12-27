# Project Handover

Last updated 26 December 2026

> **AI/LLM takeover:** start with [`docs/ai-handover.md`](docs/ai-handover.md), then read
> [`AGENTS.md`](AGENTS.md), [`docs/roadmap-next.md`](docs/roadmap-next.md), and
> [`docs/engineering-learnings.md`](docs/engineering-learnings.md). This file is a chronological
> release record. Older “next”, “open”, and “remaining” statements are historical unless repeated
> in the current takeover or roadmap documents.

## Current state

- **26 December 2026 — Sprints 17–21, local only.** Branch
  `feature/octopus-sprints-17-21` builds on the v1.0.47 source tag
  `e9703e7`. [Implementation notes and acceptance gates](docs/reviews/home-assistant-sprints-17-21.md)
  cover confirmed Octoplus participation, Go reporting, half-hour replay,
  cycle estimates and one-shot plans. Node 22.23.4 passed 985 offline
  tests, build, lint, cached audits and Homey publish validation with
  the two known warnings. Offline Chromium rendered the three affected
  widgets across 18 viewport and theme combinations. No release action,
  version change, production Flow edit, installation or field test.

- **24 December 2026 — Sprints 12–16, local only.** Based on PR #77
  `b66f4bc`. Price coverage cards and alerts (`9ec5125`), UK Energy
  estimates (`4414867`), account calendar (`a54bba0`), tariff replay
  (`33f3009`), flexible loads (`eaf2783`) and export-point checks
  (`9b12f2b`). Node 22.23.4 passed 932 offline tests, build, lint, offline
  production audit and publish validation with the two expected warnings.
  No publication, install or Homey changes. See the
  [implementation and remaining gates](docs/reviews/community-sprints-2026-12.md).

- **24 December 2026 — Sprints 6–11, merged in PR #77.** Sprint 5 merged in
  PR #76 as `7ec203f`. Protected both session feeds against replaced clients,
  clarified gas and planned charging, added dashboard device selection, daily
  ranking Flows, cached tariff explanations, optional health alerts and
  advisory load and surplus estimates. See the
  [review, arithmetic and field gates](docs/reviews/community-sprints-2026-12.md).
  Node 22.23.4 with the lockfile passed 882 tests, build, lint, offline production
  audit and publish validation with the two expected cumulative warnings.
  Browser preview used synthetic fixtures. No device, Flow, release or
  publication changes. The catalogue showed Live Build 45 and no separate Test.

- **21 December 2026 — Sprint 5 offline candidate.** Retired the unused planned
  and completed dispatch caches. A poll interrupted by a credential change
  discards its result, including provider errors. Twelve offline cases cover
  device plans, legacy account plans and completed windows. All 855 tests
  passed. Based on Sprint 4 merge `d5cf740` (PR #75).

- **10 December 2026 — Sprint 4 offline candidate.** Added response and pagination
  limits, provider cooldown handling and stale-request protection for account
  balance and tariff updates. The suite passed all 843 tests, including a
  25,001-interval consumption backfill and both completion orders after key
  rotation. Based on Sprint 3 merge `5571818` (PR #74). Homey acceptance is open.

- **6 December 2026 — Intelligent Go Boost and Cancel, local candidate.**
  Target-specific Flow cards bind to the selected linked device. The control
  path makes one mutation attempt and requires Octopus to confirm the device
  and state. Tests use a synthetic charger behind the real Flow and client
  code. The candidate has had no live charger or Homey installation test.

- **5 December 2026 — Sprint 2 offline candidate.** The cumulative meter uses
  one checkpoint for the cursor and total. Empty meter and monthly-cost
  responses preserve the last successful timestamp. Offline regressions cover
  both sides of an interrupted checkpoint write and replay from legacy state.
  The branch is local and hardware acceptance is open.

- **28 October — cross-machine continuity and support sync.** Approved v1.0.44
  Test reply sent and verified after reload. Requested 15–20 minutes of normal
  operation, new diagnostic/support snapshot and provider-app comparison. Awaiting
  evidence, not proven recovery. Current takeover guidance is consolidated in
  `docs/ai-handover.md`; `docs/handover/cross-machine-takeover.md` covers setup,
  private-evidence boundaries and the stalled original-checkout caveat. No runtime
  or release change.

- **28 October — v1.0.44 release execution.** User authorised Test and local Pro
  install, not Live/Flow/battery changes. PR #66 merged as `1da11fa`, release
  PR #67 as `55ec370`; annotated tag/GitHub release resolves to release merge.
  Version run `40699134769`, release `40699514542`, exact-tag Homey publish
  `40699638752`; 791 tests/release validation pass. Pre-install private sanitized
  baseline captured two unavailable meters and six Standard/six Advanced Flows.
  See [delivery/acceptance record](docs/handover/recovery-and-mini-evidence.md).
  Build 44 Test verified after reload/public listing; Test install and independent
  Pro app read confirm v1.0.44 enabled/not crashed. No Live/certification action.

- **28 October — local 403 lock and Mini evidence candidate.** Read-only local
  checks confirm retained meters/unavailable status and stale prices; Mini
  readings/write callbacks work. Cached 403 failures predate v1.0.43; source
  recovery permanently blocked 403 as auth. Bounded scheduled retry/migration and
  non-credential-blaming health guidance implemented, with 401 still blocked.
  Latest reporter manual report matched: selected readings step roughly half-hourly
  despite minute polling. Identifier-free discovery candidate/response row counts
  and timestamp ranges added without changing selection, queries or cadence.
  Upstream denial cause, local recovery and reporter recovery remain open.
  No install/release/Flow/battery change or reply. See
  [execution and remaining gates](docs/handover/recovery-and-mini-evidence.md).

- **28 October — v1.0.43 sample-selection release.** PR #63 merged as `164296f`;
  release PR #64 as `6f377d2`. Version run `40611401663`, release `40611639501`;
  annotated tag/GitHub release v1.0.43 resolves to release merge. 787 tests,
  lint, audit, Homey validation and PR CodeQL green. Test-only delivery authorised;
  no local installation, certification/Live, provider refresh, Flow/battery write
  or reply. Reporter cause/recovery remain unproven; see
  [delivery and field gates](docs/handover/mini-sample-selection.md).
  Exact-tag Homey publish `40611698045` succeeded; Build 43 promoted to Test and
  verified after reload plus independent public listing. Build 41 remains Live.
  No v1.0.43 tester reply sent; field retest and recovery remain pending.

- **28 October — Mini sample selection hardened.** Fresh v1.0.42 evidence confirms
  active polling but mostly stale selected samples, not Mini throttle/budget/write
  failure. Reproduced invalid-first-date poisoning, malformed-row exceptions and
  future-row masking; select latest valid non-future date, retain invalid-only
  diagnostics and never substitute receipt time or older demand for invalid newest
  demand. 787 tests, lint/audits/build/publish validation pass. No version bump,
  install, provider refresh, publication or reply. These defects are not established
  as the reporter's cause; raw response rows are unavailable. See
  [investigation and gates](docs/handover/mini-sample-selection.md).

- **27 October — Mini Test follow-up sent.** User-approved reply to J273 posted
  and independently verified after reload. Shared v1.0.42 Test link and requested
  a fresh diagnostic after 10–15 minutes of normal operation if the symptom
  persists, plus approximate observation time and whether readings never arrive
  or stop after an initial update. Optional Settings support snapshot explained.
  Waiting for his new diagnostics/feedback; installation and sustained recovery
  are unconfirmed. No private message URL/text, report ID or payload in Git.

- **27 October — v1.0.42 release for targeted Mini diagnosis.** Implementation
  PR #59 merged as `4fe6b9f`, release PR #60 as `fdeaae5`; annotated tag/GitHub
  release v1.0.42 resolves to the release merge. Version run `40589259013`, release
  `40589714724`, exact-tag Homey publish `40589805514`. 770 tests and release
  validation pass. Build 42 is verified on Test in reloaded Developer Tools and
  the independent public listing. User authorised Test only, not certification/Live, local
  installation, Flow/battery changes or posting. Fresh readback found Build 41
  already Live. Reporter cause/recovery remain unproven; see the
  [delivery record](docs/handover/mini-quiet-diagnostics.md).

- **27 October — targeted Mini diagnostics candidate.** Based on fetched main
  `809bbe2` / v1.0.41. Cache-only support metadata and bounded existing-loop logs
  distinguish subscription, discovery, budget/cooldown, telemetry and capability
  delivery. Null demand and missing measurement time no longer fabricate a live
  zero/fresh sample. Existing IDs/settings/contracts and polling cadence remain
  unchanged. No installation, provider refresh, Flow/battery action, new version,
  publication or channel change. Reporter recovery remains unconfirmed. See
  [diagnostic execution/interpretation](docs/handover/mini-quiet-diagnostics.md).

- **23 October — v1.0.41 released for testing and certification.** PR #57 merged
  as `cca1776`; release PR #58 as `809bbe2`, matching annotated tag/GitHub release.
  Version run `40026234241`, release `40026561272`, exact-tag publish
  `40026617249` succeeded; 754 tests/CI/CodeQL passed. Build 41 Test then explicitly
  authorised certification; under review on 27 October. Build 38 last verified
  Live on 23 October. A CLI v1.0.41 install failed local discovery: no successful
  Pro upgrade claimed. A fresh manual report still does not prove Mini recovery.
  The earlier candidate note below is historical, not the actual delivery state.

- **23 October — Mini throttle recovery candidate.** HTTP-200 GraphQL throttle
  errors now open the shared Kraken account cooldown rather than rewarding a
  nominally successful HTTP response. Mini polls pause without extra timers;
  Summary explains automatic retry and shows the retained sample's original age.
  Existing settings, capabilities, Flow contracts and billing paths are unchanged.
  Based on fetched main `5c11bf5`; version stays 1.0.40 pending normal release.
  The report is a manual functional diagnostic, not an automatic app crash.
  No real-account recovery, installation or Test publication claimed yet. See
  [execution and pending gates](docs/handover/mini-throttle-recovery.md).

- **9 October — v1.0.40 / Build 40 delivered to Test and Pro.** Implementation
  PR [#54](https://github.com/zarbjustin/homey-octopus-energy/pull/54) merged as
  `1ae9f39`; release PR [#55](https://github.com/zarbjustin/homey-octopus-energy/pull/55)
  merged as `08784e7`. Version run `37992003666`, annotated release run
  `37992298423` and exact-tag publish run `37992347564` succeeded. Current-head
  CI/CodeQL and 742 tests pass; full/production audits and GitHub Dependabot open
  alert readback are clear. Repeated Docker Hub 429s were resolved in a separate
  maintenance commit by using pinned official Homey CLI 4.3.1 equivalents, with
  genuine publish validation and release gates retained. Build 40 was manually
  promoted to Test, then installed using its supported Developer Tools Install
  action on the selected Pro. At 21:18 UTC, v1.0.40 is enabled/not crashed,
  both meters available, identity/settings/six Standard/five Advanced Flow
  fingerprints unchanged. Protected cached support GET responds with schema 1,
  correct version and two meters; the known degraded dispatch account persists.
  `running`/`ready` flags are unavailable in CLI readback; the responding app API
  supplies runtime evidence, not physical charging acceptance. Build 38 remains
  Live; no certification/Live, Flow edits, forced refresh or battery command.
  Earlier local-only entries below describe the implementation sequence, not
  today's delivery status. See
  [acceptance and delivery record](docs/handover/maintenance-freshness-support.md).

- **9 October — maintenance, metric freshness and support export validated.**
  Homey lint configuration 4.0.2 removes the older unpatched glob dependency chain;
  js-yaml/brace-expansion patched, full and production audits clear. Summary
  displays per-value source ages without whole-device fallback; Settings provides
  an opt-in, allowlisted, protected cache-only support preview/download. No IDs,
  credentials, raw logs/settings or automatic upload. 742 tests pass, lint/build/
  validation pass; 94 released Flow contracts preserved. Source remains 1.0.39
  pending release workflow. GitHub review, Pro installation and Test delivery
  authorised; no Live, Flow edits or battery writes. See
  [execution and acceptance record](docs/handover/maintenance-freshness-support.md).

- **9 October — four recommended follow-ups implemented locally.** The existing
  Summary widget now presents selected charging periods, deadline, caps and
  planned budget; Summary/settings add independently aged source-health guidance.
  An additive decision-change trigger persists a dedup marker in the existing
  plan store, seeds older plans silently and never adds polling. An Advanced
  explicit-input SOC/capacity/power/efficiency helper estimates duration, requires
  a real fresh reading timestamp and rejects invalid/stale/over-24-hour inputs.
  No automatic battery discovery, continuous SOC control, solar/export planning
  or battery command. Combined candidate has six additive cards; all 94 released
  Flow contracts remain unchanged. 726 tests, normal build, lint, production audit
  and publish validation pass; synthetic mobile light/dark and keyboard/focus
  checks pass. Source version stays 1.0.39; candidate not committed, installed or
  published. Real Homey UI/event/physical and release gates remain separate. See
  [execution and acceptance record](docs/handover/charging-summary-health-and-battery.md).

- **9 October — charging capacity and status follow-up implemented locally.**
  Four additive cards provide Standard-compatible plan setup, enough cheaper
  time before a deadline, a plan-decision condition and Advanced status outputs.
  They reuse the existing cache-only planner and controller; no new polling,
  scheduler, persisted key or battery control. Partial current slots and separated
  periods count as real remaining time; unknown coverage raises in conditions,
  including inversion. Current preferred eligibility is distinguished from a
  whole plan containing later fallback. All 703 tests, lint, production audit,
  Homey build and publish validation pass; all 94 released Flow contracts and
  other manifest fields are unchanged after removing the four additions.
  Source version remains 1.0.39; these additions are **not in released Build 39**.
  Local main and GitHub main matched `8e52c0a` before the work. No commit/push,
  version bump, install, upload, promotion, live Flow edit, battery command or
  community reply. Review/CI, Test delivery and notification-only field checks
  remain next; automatic SOC/solar/export planning is not implemented. See
  [execution record](docs/handover/charging-capacity-and-status.md).

- **7 October — v1.0.39 guidance update delivered for testing.** Implementation
  PR [#51](https://github.com/zarbjustin/homey-octopus-energy/pull/51) merged as
  `5527baa`; release PR [#52](https://github.com/zarbjustin/homey-octopus-energy/pull/52)
  merged as `f48f2e1`. Version run `37634301291`, release run `37634645420` and
  exact-tag publish run `37635125770` passed; annotated tag/GitHub release
  `v1.0.39` resolve to the release merge. All required CI/CodeQL green; 678 tests.
  Build 39 manually promoted to Test only. Fresh channel readback found Build 38
  already Live; this task did not promote or submit any build for certification.
  CLI local/forwarded install could not connect; the cloud devkit attempt returned
  400. Supported Developer Tools Build 39 Install on the selected Pro succeeded.
  Independent readback: v1.0.39 running/enabled/not crashed. 14:20 UTC smoke:
  two available meters and unchanged identity/settings/six standard/five Advanced
  Flow fingerprints. The known degraded dispatch account remains unchanged.
  Scoped S78 hints/guide/regressions delivered, not full health/onboarding closure.
  Post-delivery SDK check corrected the recipe: the configuration action's output
  tags make it Advanced-only; the three control Flows can be Standard. An additive
  no-output setup card remains S78 follow-up, not a change to the released contract.
  No clean install, re-pair, live Flow edit/manual trigger, battery command or
  support reply. UI/requester/overnight/physical gates and S76 coverage gaps remain.
  See [S78 record](docs/handover/s78-charging-guidance.md).

- **7 October — S78 charging guidance implemented in source.** Authorised scoped
  follow-up adds future-versus-current and trigger-versus-condition hints, a
  mobile-friendly configure/start/late-battery/stop guide and six new regressions.
  All 678 tests, Homey build, lint, production audit and publish validation pass
  (only the two expected cumulative-direction warnings). Electricity card
  contracts match v1.0.38 after excluding hints; generated manifest matches Compose.
  No runtime code, legacy trigger semantics, IDs/arguments/tokens, widget, polling,
  version or dependency change. Legacy equal-price suppression is characterised
  and documented, not silently changed. Broader S78 health/onboarding and real
  UI/requester acceptance remain open. No Homey install/Flow change/battery action,
  App Store upload/promotion or support reply was performed. See
  [execution record](docs/handover/s78-charging-guidance.md).

- **7 October — documentation and project-memory sync.** Local `main` matched
  GitHub at `273e59a` before this update. Current takeover, roadmap and engineering
  learnings now capture the 5–6 October support follow-up and remaining acceptance
  gates. Existing Flow numeric limits, optional Number tags and band boundaries
  are explained in the charging guide; real-UI hints/feedback remain proposed S78
  work. S81–S83 are delivered Test software, not pending implementation. No app
  version, runtime, Homey install, Flow, certification or channel change is part
  of this documentation update; release observations below remain dated 5 October.
  Local validation: 672 tests, lint, 14 focused docs/band/release checks, 31 local
  Markdown links and diff whitespace checks pass; production audit is clear.
  GitHub readback shows four development-scope dependency alerts (two high
  `js-yaml`, two medium `brace-expansion`), retained as separate S77 work.

- **5–6 October — community/support follow-up delivered.** The approved v1.0.38
  Test update was posted in the
  [public support topic](https://community.homey.app/t/156860/36). Follow-up guidance
  distinguished direct p/kWh inputs from optional Number-variable tags, explained
  current-price checks versus future planning, and invited further feedback on
  the card design. This record retains generic requirements only, not private
  correspondence. No requester field pass or physical charging result was received;
  support replies do not close the shortened-soak or other acceptance gaps.

- **5 October — v1.0.38 DELIVERED FOR TESTING.** Implementation
  PR [#46](https://github.com/zarbjustin/homey-octopus-energy/pull/46) merged as
  `00fc304`; release workflow `37377811314` prepared PR
  [#47](https://github.com/zarbjustin/homey-octopus-energy/pull/47), merged as
  `6ff6c13`. Annotated tag/GitHub release `v1.0.38` resolve to that release merge.
  Required CI and release CodeQL checks passed; 672 tests. Normal fresh CLI 4.5.2
  build/install with isolated tooling Node 24.21.0 succeeded; app Node 22 baseline
  unchanged. 21:48 UTC readback: v1.0.38 running/enabled/not crashed, two meters
  available, device identities/settings and six standard/five Advanced Flow
  fingerprints unchanged. Cached cost/billing and other source diagnostics had
  successful post-install updates and zero coverage failures. Known dispatch
  degraded account remains unchanged. Publish run `37378428284` passed against
  the exact `v1.0.38` tag and uploaded Build 38, manually promoted to **Test only**.
  Developer Tools verified v1.0.38 / Build 38 Test; Build 36 / v1.0.36 remains Live.
  [Test app](https://homey.app/a/uk.co.zarb.octopusenergy/test/).
  No certification submission or Live promotion. UI/requester/IOG overnight/
  unsupported-tariff/physical gates remain open; shortened S76 is not a 48-hour
  pass. No clean
  install, re-pairing, production Flow edit/manual trigger or battery command.

- **5 October — Test delivery authorised and in progress.** User confirmed Test
  channel publication of the combined charging/reliability candidate after BBA-10
  closure. Existing v1.0.37 Pro readback: two available meters, six standard and
  five Advanced Flows; dispatch degraded remains the known baseline. Preserve
  identities/settings/Flows and use the release/publish workflows. No new build
  or channel claim until verified; no certification/Live or physical charging
  authorisation.

- **5 October — reporting release blocker closed locally.** BBA-10 no longer
  counts missing consumption prices or standing charges as free, borrows an
  invalid Economy 7 row, or makes an unpriced comparison baseline £0. Known cost
  coverage gaps retain values/timestamps and immediately demote source freshness;
  settled cumulative usage still commits. Export lookup failures no longer
  overwrite the prior billing summary. Recovery and trigger-suppression tests
  added; all 672 tests, build, lint, production audit and publish validation pass.
  All 80 released Flow contracts, capability and driver/settings contracts remain
  unchanged, with 14 additive charging cards. User requested App Store delivery
  and then asked about the blocker; Test versus certification/Live confirmation
  remains pending. No version bump, installation, live Flow/battery action,
  commit/push, upload or promotion performed. Field gates remain open.

- **5 October — app-wide bug bash, local only.** Eight confirmed bug families
  fixed plus deadline formatter optimisation. API/body timeout, Kraken redirects/
  privacy/Retry-After, missing balance/carbon/gas values, billing price gaps and
  ambiguous IOG rows have synthetic regressions. 664 tests and full local gates.
  BBA-10 was a P1 delivery stop at that review; closed locally above. See
  [`docs/blueprint/08-bug-bash-report.md`](docs/blueprint/08-bug-bash-report.md).
  No live account call, install, Flow change, charging write, commit/push,
  publication or public reply. Community reporter cannot currently retest.

- **5 October — S81–S83 charging software complete locally.** Fourteen additive
  cards include exact local deadlines, every-slot selection, bounded fallback,
  a persisted configured plan, replan/restart-safe per-run lifecycle and cache-only
  boundary/expiry timers. Unit/controller/device tests cover unknown inversion,
  partial intervals, clock changes, price corrections, persistence failure and
  timer cleanup. Full local build/test/lint/audit/publish validation checked.
  Standard/Advanced Flow recipes and separate field gates are in the S81–S83
  record. No version bump, install, live Flow/battery write, commit, push or publish.
  Earlier partial-candidate entries below are historical, not outstanding code work.
  Final local evidence: Node 22.23.2, 651 passing tests, lint clean, production
  audit zero vulnerabilities, publish validation passes with only the two
  expected direction warnings. All 80 prior Flow card contracts unchanged;
  14 additions. Deployment/requester/physical acceptance still pending.

- **5 October — charging candidate implemented locally.** Seven new additive
  cards cover configured bands, threshold availability/current eligibility,
  every-slot selection, optional bounded duration and observed threshold-run edges.
  Cached selected-meter rates only; no outbound request, battery write or new widget.
  Full local tests/build and audit/validation checked. No version bump, install,
  commit, push or publication. Exact-deadline, replan and bounded-plan lifecycle
  gates remain explicit in the S81–S83 record; not full sprint closure.

- **5 October 2026 — local S81 started; soak monitoring ended early.** User
  authorised roadmap refinement and local development. Primary use case is all
  qualifying threshold slots; bounded fallback/duration remain optional. Initial
  pure calculation and focused tests added, no Flow wiring or delivery yet.
  Latest 20:20 UTC smoke matches baseline. Heartbeat paused; stable samples are
  not a verified 48-hour soak. Reporter/UI/IOG/unsupported-tariff gates stay open.
  No Homey installation, Flow edits, charging writes or Live promotion performed.

- **4 October 2026 — charging-Flow roadmap captured, not implemented.** User
  approved S81–S83 planning: numeric price-band/horizon conditions (BL-40),
  explicitly bounded cheapest-slot fallback (BL-41), and separated-slot lifecycle
  plus practical Flow recipes (BL-42). Priority after S76 is S77/S78 then S81–S83,
  before optional S79/S80. The public repository records generic requirements
  only; private-source messages and identifiers are excluded. No runtime/version,
  Homey setting/Flow or release change. Scope and acceptance gates:
  [`docs/handover/sprints-81-83-charging-flows.md`](docs/handover/sprints-81-83-charging-flows.md).

- **v1.0.37 (4 Oct 2026) — DELIVERED FOR TESTING: S73–S75; S76 field gates open.**
  Implementation PR [#42](https://github.com/zarbjustin/homey-octopus-energy/pull/42)
  merged as `c6bec3d`; release workflow `37230678343` created release PR
  [#43](https://github.com/zarbjustin/homey-octopus-energy/pull/43), merged as
  `47e3297`. GitHub tag/release `v1.0.37` verified at that release commit. Publish
  run `37230914547` passed all gates and uploaded Build 37, then manually promoted
  to **Test only**. [Test app](https://homey.app/a/uk.co.zarb.octopusenergy/test/).
  Normal install with official CLI 4.5.2 / isolated tooling Node 24.21.0 succeeded;
  app runtime/Node 22 project baseline unchanged. Post-install 20:11 UTC: app
  running/enabled/not crashed, two meters available, device identity/settings and
  six standard/five Advanced Flow definitions unchanged. All seven widgets
  registered; meter updates observed. First successful Saving Sessions poll had
  71 expired rows and zero trigger attempts. Dispatch remains degraded, not claimed
  recovered. Final 615 tests, lint, production audit and publish validation green.
  An initial skip-build install failed with a missing widget asset and stopped
  the app; a fresh normal build/install resolved it without cleaning or re-pairing.
  No production Flow was edited/manually triggered, charging write performed,
  certification/Live promotion submitted, or community post sent. The 48-hour
  soak, real widget interactions, IOG night boundary, unavailable tariff matrix
  and reporter confirmation remain pending; see the execution record below.

- **S73–S76 execution (4 Oct 2026) — implementation complete through S75;
  integration and delivery in progress.** S73 (`b8e7f11`) adds history-safe,
  persisted lifecycle attempts; S74 (`400ddce`) removes widget-driven acquisition
  and adds background cooldowns; S75 (`7674c84`) adds evidence-based dispatch
  eligibility and fail-closed incomplete snapshots. Full gates passed with
  591/604/612 tests respectively. CLI 4.3.1 is authenticated; the configured Pro
  was read back running v1.0.36, with two available Octopus meters. No production
  Flow was manually triggered or edited. The user approved install, PR delivery
  and Draft/Test publication; Live remains separately approved. Actual evidence
  and unresolved field gates:
  [`docs/handover/sprints-73-76-execution.md`](docs/handover/sprints-73-76-execution.md).

- **4 October 2026 — S73–S80 roadmap defined; not implemented.** Community feedback
  and twelve Homey manual diagnostics were reviewed. Build 36 is now verified Live;
  local installation and outstanding field checks remain unverified. S73–S76 plan
  announcement lifecycle/deduplication, cache-only widget recovery, dispatch
  eligibility, and release/support closure. S77–S80 are gated maintenance,
  supportability, solar/export and advice proposals. An isolated replay confirmed
  that 51 expired sessions produce repeat announcements because only 50 known IDs
  are retained; the reporter-specific cause is not yet established. The portal's
  zero automatic crash counts do not close functional bugs. Current priorities:
  [`docs/roadmap-next.md`](docs/roadmap-next.md); task-level acceptance gates:
  [`docs/handover/sprints-73-80-spec.md`](docs/handover/sprints-73-80-spec.md).
  No runtime code, version, local device, public post or release was changed.
- **v1.0.36 (9 Aug 2026) — DELIVERED: configurable widget price bands (S71–S72).**
  Enhanced the existing Agile Prices and Price Timeline widgets following Homey Community feedback.
  Both widgets now use the shared `lib/widgetPriceBands.js` classifier: negative, green, yellow,
  orange, and red, with editable 10p/20p/30p defaults and safe fallback for invalid ordering.
  Standard, colour-blind-friendly, and high-contrast palettes are available. Textual range legends
  and exact per-bar accessible labels ensure colour is not the only cue. Agile Prices keeps its
  classic purple/cheapest-green mode, while price-band mode preserves current-slot and cheapest-slot
  markers independently. The widget APIs remain cache-only and add no polling. PR #38 merged as
  `57afaa3`; publish run `31325567683` passed audit, lint, 577 tests, publish validation, and upload,
  creating Homey Build 36 and GitHub release `v1.0.36`. **Manual steps:** promote Build 36 to
  Test/Live and install locally once npm/Homey CLI access is restored on the delivery Mac.
- **AI-ready handover pack refreshed (25 Jul 2026).** Added repository-wide agent instructions,
  a concise current-state takeover, a current optional roadmap, and durable engineering learnings.
  `ROADMAP.md` now points to the authoritative post-v1.0.35 roadmap instead of presenting historical
  sprint status as current.
- **v1.0.35 (25 Jul 2026) — SHIPPED: Energy Optimiser + final BL-25/26/27 surfaces.**
  Publish run `30135586673` (green — Build 35). **BL-25:** pure
  `lib/planning/costCarbon.ts` selects one contiguous window after fairly normalising price and
  regional carbon-forecast scales; it requires complete continuous price + carbon coverage, excludes
  an in-progress slot from new charge plans, weights a partially used final slot, and labels cost,
  emissions, confidence and cheapest-window trade-offs as estimates (never settlement). Existing
  `plan_green_charge` ID is preserved with expanded tokens. **BL-26:** new interactive Energy
  Optimiser widget (cheapest/balanced/greenest + 1/2/4-hour controls), reading cached device state
  only — zero new API cadence. **BL-27:** `green_charge_window_started`,
  `in_green_charge_window`, and `export_peak_started`; slot-edge detection handles equal-price
  plateaus, rising-edge checks prevent repeat fires, and the green trigger waits for the same-cycle
  carbon refresh. Carbon API rows with missing intensity are dropped rather than becoming a false
  zero. Commits: `b05ab64` (feature), `0b5458d` (release). 570 tests pass, lint/audit/publish
  validation green. Local install verified on **Justin's Homey Pro** via `homey app install`
  (the first `--clean` attempt returned Homey's generic "Missing File"; the normal packed install
  succeeded). **Manual step:** promote Build 35 → Test/Live at
  https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy/build/35.
- **v1.0.34 (24 Jul 2026) — SHIPPED: "today so far" tiles (BL-31) + test-lint/SBOM (BL-29).**
  Publish run `30133681243` (green — Build 34). **BL-31:** additive calendar "today so far" tiles on
  the electricity meter — `octopus_usage_today_so_far` + `octopus_cost_today_so_far` compute
  midnight→now (local, DST-safe via `localMidnight(0)`) from settled records in
  `OctopusMeterDevice.refreshTodaySoFar`, alongside the unchanged rolling "last 24h" caps; read
  `null` ("–", not-settled-yet) rather than a false 0 while REST lags ~24h; migrated onto existing
  devices via `addCapability` in the electricity `onInitExtra`. **BL-29:** ESLint config previously
  ignored `test/` + all `*.js`; added a JS override (`espree` +
  `@typescript-eslint/disable-type-checked`), fixed all surfaced issues, so `npm run lint` now covers
  the whole repo (test + widget JS); added a supply-chain/SBOM/provenance section to `SECURITY.md`.
  **CI fix:** all three workflow audit gates scoped to `npm audit --omit=dev` (bare audit began
  failing on dev-only ESLint-toolchain advisories that never ship in the app). 548 tests pass, full
  lint clean, all gates green. **Manual step:** promote Build 34 → Test/Live.
- **Blueprint backlog complete.** BL-25/26/27 shipped in v1.0.35 and BL-31 in v1.0.34. Remaining
  work is deliberately exploratory only: innovation-catalogue picks and exhaustive Dutch Flow-card
  translation. There is no committed roadmap debt.
- **v1.0.33 (22 Jul 2026) — SHIPPED: internationalisation (BL-28); Phase 5 committed items COMPLETE.**
  Publish run `29940317544` (green — Build 33). Runtime i18n infrastructure (`/locales/en.json` +
  `nl.json`); all user-facing push notifications + boost-control error messages resolve via
  `homey.__()`. Static Dutch for the app store description, the 3 device (driver) names, and all 30
  value (capability) titles. Locale-parity test guards key/placeholder parity. Exhaustive Flow-card
  translation is a **deferred incremental community task** (infra is in place). Release commit
  `f084183`. 546 tests pass, all gates green. **Manual step:** promote Build 33 → Test/Live.
- **Phase 5 + optional Phase 4 follow-ons — COMPLETE.** BL-24 (dispatch control, v1.0.32), BL-28
  (i18n, v1.0.33), BL-31 (calendar tiles, v1.0.34), and BL-25/26/27 (optimiser/widget/Flow,
  v1.0.35) are delivered. Only uncommitted innovation-catalogue exploration and incremental
  community translation remain.
- **v1.0.32 (22 Jul 2026) — SHIPPED: Intelligent Octopus Go dispatch control (S64 + S65).**
  Publish run `29933694280` (green — Build 32 uploaded). **S64 read-only:** `ev_boost_active` Flow
  condition, `DispatchView.boostingNow`, `DispatchPoller.isBoosting()` (fail-closed on stale).
  **S65 consent-gated write:** `KrakenClient.updateBoostCharge(deviceId, 'BOOST'|'CANCEL')` (verified
  device-scoped mutation), `bumpCharge()`/`cancelBoost()` (resolve a boost-capable EV/charge-point,
  refuse without consent), Flow actions `bump_charge`+`cancel_boost`, and the "EV boost control
  (advanced)" opt-in (`enable_boost_control`, **default OFF**). Release commit `3a9d260`. 543 tests
  pass, all gates green. **Still recommended (not release-blocking):** a one-time live verify —
  enable the setting, run `bump_charge`, confirm `currentState → BOOSTING`, then `cancel_boost`.
  Safe to ship unverified because the write is opt-in-off and fails closed. **Manual step:** promote
  Build 32 → Test/Live at https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy.
- **Phase 5 opened.** BL-24 (dispatch control) delivered. Remaining Phase 5: BL-28 (i18n) + the
  innovation catalogue; remaining Phase 4 is optional (BL-25/26/27/31).
- **v1.0.31 (22 Jul 2026) — SHIPPED: Power Up automation + accessibility (S63); Phase 3 complete.**
  Release commit `a535119`, publish run `29925835310` (green — App Store build uploaded). **BL-21**
  — Power Up (Free Electricity) automation parity, reusing the saving-session poller machinery (no
  new Kraken requests): `free_electricity_announced` + `free_electricity_starting_soon` (lead arg,
  BL-20 per-15-min-bucket de-dup) triggers, a `free_electricity_active` condition backed by a
  poller-written `feActiveUntil` timestamp (settings-read only, fail-closed), and an opt-in start
  reminder gated by a new `notify_free_electricity` setting (default on). **BL-16** — accessibility
  pass across all six widgets + settings: `lang="en"`, `role="region"`+`aria-label` on each widget
  live region, and darkened low-contrast status text to WCAG AA at small sizes (amber
  `#b45309`→`#92400e`, unknown-badge grey `#6b7280`→`#4b5563`). 534 tests pass, tsc + lint clean,
  publish-validate green. Commits: `536b06f` (BL-21+BL-16), `a535119` (release). **Manual step:**
  promote v1.0.31 to Test/Live at
  https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy.
- **Phase 3 — COMPLETE** (BL-15/16/17/18/20/21 all shipped). **Next per roadmap:** remaining Phase 4
  is optional/low-priority only (BL-25 carbon/cost + export/Flux optimiser, BL-26/27 new widgets/Flow
  cards, BL-31 calendar "today so far" tiles). The next real frontier is **Phase 5 — BL-24 dispatch
  **control** (consent-gated, reference-client-verified, read-first)** — highest API risk; see the
  cross-discipline disagreement resolution in `docs/blueprint/14-engineering-backlog.md`.
- **v1.0.30 (22 Jul 2026) — SHIPPED: honest tariff comparison + saving-session de-dup (S62).**
  Release commit `9d35bce`, publish run `29922819318` (green — App Store build uploaded). **BL-19**
  — pure `lib/compare/tariffComparison.ts` (`rankTariffs`: eligibility-gated, confidence level,
  explicit not-evaluated reasons, never labels a single "best"); rewired `compareTariffs` +
  reworded the `find_best_tariff` Flow card and tokens. **BL-20** — `saving_session_starting_soon`
  now fires at most once per session per 15-minute bucket (`startingSoon` list in `PollerState`,
  persisted/trimmed like `known`/`started`/`ended`), suppressing duplicate fires after an app
  restart while preserving per-Flow lead-time re-evaluation (listener still gates on `minutesUntil`).
  528 tests pass, tsc + lint clean, publish-validate green. Commits: `b02ce48` (BL-19), `9831384`
  (BL-20), `9d35bce` (release). **Manual step:** promote v1.0.30 to Test/Live at
  https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy.
- **Sprint S62 "Tariff comparison 2.0 + saving-session de-dup" — COMPLETE.** Community research on
  Octopus tariff eligibility + honest savings framing; three-lens plan applied. Kept the same
  candidate set (Current/Agile/Go/Flexible) — eligibility-gating logic exists in the pure module for
  future use. **Next per roadmap:** S63 (BL-16 accessibility, BL-21 Power-ups), then Phase 5 (BL-24
  dispatch control).
- **v1.0.29 (22 Jul 2026) — SHIPPED: target-rate automation + dispatch-aware Flows (S61).**
  Release commit `2113a1b`, publish run `29919586047` (green — App Store build uploaded). BL-22
  target-rate condition/trigger/action (cheapest N hours under a price cap before a deadline, push
  trigger, `target_met` result; pure `lib/planning/targetRate.ts`) + BL-23 dispatch-awareness
  (`dispatch_starts_within` + `get_next_dispatch`, `DispatchView` freshness with fail-closed
  automations). Zero new requests. Flow cookbook: `docs/flow-cookbook-target-rate.md`. **Manual
  step:** promote v1.0.29 to Test/Live at
  https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy.
- **Sprint S61 "Automation for power users" — COMPLETE.** Tri-model reconciled plan (Sol/Opus/5.5);
  branchable `target_met`**, not a new engine. Shipped: **BL-22** — pure `lib/planning/targetRate.ts`
  (`evaluateTargetRate`: cheapest N half-hours ≤ cap by a deadline, fail-closed on incomplete horizon,
  cap-not-met as a first-class result, floors `now` so an in-progress slot counts) + Flow cards
  `in_target_rate_window` (condition), `target_rate_window_started` (rising-edge device trigger on the
  existing half-hour price path — no timer), `get_target_rate_plan` (action, full token contract).
  **BL-23** — added `observedAt`+`freshness` to `DispatchView` (stale after ~2.5 poll cycles, from the
  last successful poll) and `dispatch_starts_within` condition + `get_next_dispatch` action, both
  **fail closed when stale** so a target-rate Flow can defer to the car's own IOG schedule (community
  best practice). Soft-deprecated `in_cheapest_plan` (hint → target-rate; ID kept) + a Flow cookbook
  (`docs/flow-cookbook-target-rate.md`). **Zero new requests** (recompute on the existing rates/price
  events). 520 tests pass, tsc + lint clean, publish-validate green. Commits: `4aa7a56` (pure lib),
  `b72b2b0` (BL-22 Flow), `4cf1f2e` (BL-23 + freshness), + soft-deprecate/cookbook. **Next:** bundle
  S61 into a release (next version) when ready.
- **v1.0.28 (22 Jul 2026) — SHIPPED: budget alerts + per-source freshness + 7-day breakdown.**
  Bundles the S60 "Trust & Money" user-facing work (release commit `2c4f2f6`, publish run
  `29915132425`, green — App Store build uploaded). BL-15 (`data_source_stale` Flow condition +
  per-source widget freshness badges), BL-17 (Flow-trigger "24h" wording), BL-18a (monthly +
  projected budget triggers, `monthly_cost_above` condition), BL-18b (settled 7-day usage breakdown
  in the summary widget). Under it, the S60 foundation shipped too: `lib/reporting/` seam
  (`cost.ts`/`settlement.ts`), `settledThrough` contiguous fix, generation-safe reporting. 499 tests
  green. **Manual step:** promote the v1.0.28 build to Test/Live at
  https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy.
- **Sprint S60 "Trust & Money" — COMPLETE** (spec: `docs/handover/sprint-s60-trust-and-money-spec.md`).
  **Step 1** golden/characterization tests for `refreshMonthlyCost`/`refreshDayBreakdown` (`220d005`);
  **Step 2** pure cost calculators → `lib/reporting/cost.ts` (`rateForRecord`, `consumptionCostPence`,
  `windowCostPence`, `standingChargePence`, `peakOffPeakCostPence`), device delegates via
  `costOptions()`, behaviour-preserving (`6347e11`); **Step 3** two correctness fixes —
  `contiguousSettledThrough` (`lib/reporting/settlement.ts`) replaces the `settledThrough =
  max(interval_end)` gap-overstatement (`9d244b2`), and **generation-safe reporting** (`444c0de`):
  `refreshMonthlyCost`/`refreshBillingSummary`/`refreshDayBreakdown` now take the refresh generation
  and re-check `supersededDuringReporting()` after each network fetch and before every write, so a
  refresh superseded mid-fetch can't overwrite a newer summary (BL-08 cumulative writer untouched).
  **480 tests pass, tsc + lint clean.**
  **Next in S60 — FEATURE PHASE (each needs a product decision, do not autopilot):**
  **BL-17** (`usage_today`): **RESOLVED as relabel-only** — the honesty defect (BB-08) is fixed by
  wording (capability titles are "Usage/Cost (last 24h)"; Flow-trigger titles aligned to "Usage/Cost
  (24h)", commit `98575d2`). The rolling-24h **calculation is intentionally kept** — the REST
  consumption API lags ~24h so a true calendar-day figure would read ~0 most of the day (a known HA
  friction) and migrating would break the compatibility contract (Flows expecting a 24h total). A
  true "today so far" tile is a Phase-4 ADDITIVE enhancement (**BL-31**), not a fix. Full rationale +
  evidence in `docs/handover/sprint-s60-trust-and-money-spec.md` (BL-17 decision). **Next release
  changelog** should note the Flow-trigger rename.
  **BL-15** — SLICE 1 DONE (per-source freshness): `getDataFreshness()` now returns a `sources` map
  (`current`/`stale`/`unknown` per area, with `updatedAt`+`ageMs`, last value retained not blanked —
  the R-018 antidote), derived from persisted per-area `lastSuccess` via the non-mutating
  `opaqueKey`; new `isDataSourceStale(source)` + a **`data_source_stale` Flow condition** (source
  dropdown: any/price/consumption/carbon/balance/billing). Reuses `lib/freshness.ts` `FreshnessState`.
  All 6 widget `api.js` already forward `getDataFreshness()`, so the per-source data flows to every
  widget for free. **SLICE 2 (next):** render per-source stale badges in the 6 widget frontends
  (show last-updated age; never blank) — todo `s60-bl15-badges`. Next-release changelog should note
  the new stale-data Flow condition + per-source freshness. **BL-18a DONE (budget Flows):**
  `monthly_cost_above` trigger (crossing-gated via `crossedAbove` on the SETTLED month-to-date
  `octopus_cost_month`, fires once per month naturally), `projected_cost_above` trigger
  (estimate-labelled early warning on `octopus_cost_projected`), and a `monthly_cost_above` condition
  — budget is a Flow arg (no new setting), mirroring the community BottlecapDave numeric_state
  pattern natively. Fired from `refreshMonthlyCost`; `app.ts` run listeners gate the crossing;
  import-electricity only. **BL-18b (next):** settled-consumption insights via REST `group_by`
  (bounded, `group_by` is consumption-only — cost/peak from raw settled half-hours + rates), Homey
  Insights + a breakdown widget, mandatory "settled through &lt;date&gt;", no "best"/savings.
  **BL-18b ASSESSMENT:** its CORE is already delivered — `octopus_cost_month`/`_yesterday`/`_today`
  and `octopus_usage_today` all have `insights: true` (Homey auto-charts the settled series), and
  BL-18a added the budget/overspend triggers. The only remaining incremental value is a **REST
  `group_by` historical daily breakdown** (backfills what Homey Insights can't, since Insights only
  records forward from install). That's a scoped UI slice needing one design steer: placement
  **BL-18b DONE (settled history):** `getSettledDailyUsage(days)` — REST `group_by=day` settled daily
  kWh over a bounded window (3h cache, partial current day excluded, fails closed to []),
  consumption-only (`group_by` aggregates away the half-hour shape). Rendered as a "Last 7 days
  (settled)" breakdown in the summary widget — backfills what Homey Insights can't (it only records
  forward from install). **S60 sequence BL-15 → BL-18a → BL-18b COMPLETE.** Remaining S60 items are
  the deferred façade cleanup (optional) and the additive BL-31 calendar "today so far" tile (Phase
  4). Next-release changelog should cover: Flow-trigger "24h" rename (BL-17), the `data_source_stale`
  condition + per-source freshness badges (BL-15), the monthly/projected budget triggers + condition
  (BL-18a), and the 7-day settled usage breakdown (BL-18b).
  settled insights + budget Flows (REST `group_by` is consumption-only; cost/peak from bounded raw
  half-hours + rates; settled-vs-estimate discipline per the spec). Reporting seam (`lib/reporting/`)
  is ready for BL-18's `SettledInsightsService` to reuse.
- **v1.0.27 (21 Jul 2026) — IOG automatic day/night from `rateType` (community 156860, Darren).**
  Follow-up to v1.0.26 after Darren reported the price still didn't flip to 6.90p at 23:30 (he was on
  the pre-fix build). **Public Kraken schema introspection** (`https://api.octopus.energy/v1/graphql/`)
  revealed `HalfHourlyTariff.unitRates` rows carry a **`rateType`** field (enum: STANDARD, OFF_PEAK,
  ECO7_NIGHT, PEAK, EV_DEVICE_OFF_PEAK, HMC_GUARANTEE_*, …) that our query never requested — so the
  6.90p guaranteed off-peak band, published as a distinct OFF_PEAK row next to the STANDARD day row,
  was invisible and everything priced at STANDARD. v1.0.27 now requests `rateType` and, when the API
  exposes a household off-peak band, **automatically** reconstructs the day/night schedule
  (`iogHouseholdBands` in `lib/pricing/iogSchedule.ts` — most-recent *active-at-now* STANDARD/PEAK/
  ECO7_DAY/WEEKDAY day band + OFF_PEAK/ECO7_NIGHT night band, excluding EV_DEVICE*/HMC*, never a
  future-dated row). Order in `intelligentGoBaseRates`: automatic published bands → configured
  `iog_night_rate` (v1.0.26 manual fallback) → flat rows. An identifier-free diagnostic log line
  (`iogRateTypeSummary`, e.g. `STANDARD=28.86,OFF_PEAK=6.90`) reveals exactly which bands a user's
  account publishes — so Darren's next log confirms whether the automatic path applies or the manual
  box is needed, ending this incident's history of unverified schema hypotheses. Tri-model review
  (Sol + 5.5 + Opus) of the delta: Sol caught a future-row pricing bug (fixed with the active-now
  `asOf` check + test); Opus/5.5 confirmed sound. 463 tests pass, tsc + lint clean, publish-validate
  green, `npm audit` clean. Reply draft: `docs/handover/darren-iog-night-rate-reply.md` (updated).
  **Manual step remaining:** promote v1.0.27 to Test and ask Darren for one fresh post-23:30 log.
- **v1.0.26 (21 Jul 2026) — IOG night-rate setting + planned-dispatch resilience (community 156860).**
  Bug A: added the optional `iog_night_rate` device setting so a flat HalfHourly series can be
  synthesised into day/night (`isFlatUnitRates`/`iogFlatDayRate` + `synthesiseIogDayNightRates`),
  shared horizon `iogScheduleWindow()` (−45..+3) so month/billing history prices correctly. Bug B:
  `KrakenClient.query()` opt-in `allowPartial` (only `getDevices` opts in) so a nullable
  `status{currentState}` error no longer sinks the dispatch read; `getFlexPlanned` uses
  `Promise.allSettled` and fails closed on any candidate error (legacy account feed reserved for
  device-less accounts). Shipped: release `ea6b738`, publish run `29876352515` (green).
- Repository: `zarbjustin/homey-octopus-energy` (public), default branch `main`.
- App ID: `uk.co.zarb.octopusenergy`.
- Prior source version: `1.0.25`; release tag: `v1.0.25` (GitHub release published). Homey
  **Build (v1.0.25)** uploaded to the App Store on 21 July 2026 (publish run `29871078184`,
  green). This build batches the internal safety/hardening work: **BL-08** (cumulative energy-meter
  writer is stale-write-safe — generation fence + serialized commit queue with inside-lock
  re-read, preventing rare double-count/regression when refreshes overlap) and **BL-30** (Kraken
  token renewed from its own JWT `exp` claim; authenticated GraphQL requests pinned to the
  configured Octopus origins). Zero user-visible change. Prior build v1.0.24 (`3525d40`) fixed the
  IOG **cost tiles showing £0** via `costRatesForWindow` (price history from the authoritative live
  series when the public REST feed is empty); v1.0.23 (`4fb83a3`) fixed the IOG
  Lowest/Highest/Average price-today tiles staying blank (`refreshPriceStats` samples `rateAt`
  across the local day). **Known IOG limitation:** Darren's HalfHourly feed publishes only the
  single standard rate (~28.86p) — the overnight cheap band is not exposed as a half-hourly rate —
  so Lowest=Highest=Average and off-peak usage prices at the day rate (non-zero, but not the ~7p
  overnight rate). **Manual step remaining:** promote the build to Test/Live at
  https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy, then ask Darren
  (community 156860) to confirm the cost tiles now populate.
- Recent ships this line: v1.0.20 (IOG tariff-union + census), v1.0.21 (IOG HalfHourly.unitRates
  first-class pricing — Darren confirmed working, log `c0da5fef`), v1.0.22 / Build 22 (Sprint 60
- Recent ships this line: v1.0.20 (IOG tariff-union + census), v1.0.21 (IOG HalfHourly.unitRates
  first-class pricing — Darren confirmed working, log `c0da5fef`), v1.0.22 / Build 22 (Sprint 60
  stability & privacy hardening), v1.0.23 (IOG price-today tiles fix). Phase 2 (S52 god-object
  decomposition, BL-07) in progress: slice 1 landed `lib/timezone.ts` + `lib/redact.ts` (commit
  `7604646`); slice 2 landed `lib/DeviceScheduler.ts` (the three refresh timers) + `lib/health.ts`
  (pure `refreshHealthDecision`), commit `30b7acc`; slice 3 landed `lib/pricing/iogSchedule.ts`
  (`iogUnitRatesToRates` + `synthesiseIogDayNightRates`) + `lib/pricing/priceGap.ts`
  (`isRecoverablePriceGapError`), commit `a647d39`; slice 4 landed `lib/consumption/cumulative.ts`
  (`computeCumulativeUpdate` — the single cumulative-meter writer), commit `216e527`; slice 5
  landed `lib/planning/window.ts` (`computeRatesHorizon`, `computeUpcomingExtremes`,
  `isWithinCheapestPercentile`), commit `7f1d5d4`. **BL-08 / R-004 done** (commit `6a1d9a3`):
  the cumulative-meter writer is now stale-write-safe — a monotonic refresh generation fences
  superseded refreshes (after the 90s watchdog reset), and the read-modify-write is strictly
  serialised on a per-device commit queue that re-reads the cursor inside the critical section
  (no double-count / regression). Deliberate correctness-over-liveness tradeoff documented
  (Homey writes are uncancellable; the realistic hang vector is the network fetch, outside the
  mutex). Tri-model reviewed (GPT-5.6 Sol, 3 rounds). `OctopusMeterDevice` ~2346 LOC, zero
  user-visible change, 438 tests green. Next decomposition slice per
  `docs/blueprint/16-implementation-plan.md` §2.1: extract a thin `ReportingService`, then make the
  device a lifecycle façade. **BL-30 (API hardening) substantially complete** — JWT-`exp`-based
  token refresh (commit `224a7e1`, `lib/jwt.ts`), GraphQL origin pinning for authed requests
  (commit `d1f9f82`, `assertAllowedOrigin` + REST `getAll` already pinned), bounded REST
  pagination (pre-existing `MAX_PAGINATION_PAGES`), and centralised unsupported-field backoff
  (pre-existing `KrakenClient.isUnsupportedFieldError` + 24h points backoff). **Shipped in v1.0.25**
  (release commit `b94c041`, publish run `29871078184`, green) — BL-08 + BL-30 are now released.
  Remaining Phase 2 (optional, lower value): a thin `ReportingService` + device-as-façade (mostly
  mechanical relocation of I/O orchestration).
- `main` HEAD is `9990cb4`. The v1.0.23 ship is commits `4fb83a3` (fix) + `9990cb4`
  (release bump). All pushed directly to `main` (owner bypass of the
  PR rule); CI, Validate, CodeQL, Create GitHub Release, and Publish Homey App all green.
- Previous: Build 19 / version `1.0.19` uploaded 20 July 2026 (S50 + S51 part 1);
  it is superseded by Build 20.
- Homey App Store: Build 13 / version `1.0.13` remains live. Build 17 / version
  `1.0.17` is in Test and under certification review.
- Build 16 / version `1.0.16` was retracted from certification on 20 July 2026 and
  is now marked superseded by Build 17. Builds 14 and 15 were retracted earlier.
- Test channel: https://homey.app/a/uk.co.zarb.octopusenergy/test/
- Build status: https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy/build/20
- Community support topic: https://community.homey.app/t/156860
- CI note: the `Publish Homey App` and `CI` workflows run `npm audit` as a hard gate.
  A high-severity `brace-expansion` advisory (GHSA-3jxr-9vmj-r5cp) blocked the first
  v1.0.20 push and was cleared with a lockfile-only `npm audit fix` (commit `d552420`).
  Keep the audit gate green before any release push.
- GitHub has no open pull requests and the remote contains only `main`. Any local
  remote-tracking references for earlier `release/*` or `agent/*` branches are
  stale, fully merged history and can be removed with `git fetch --prune`.

## Next-model entry point

- **Immediate:** promote Build 20 to Test, post the drafted reply
  (`docs/handover/darren-iog-reply-v1.0.20.md`) to community 156860, and wait for
  Darren's fresh log. The new `iogResolve` census (`typenameHistogram`,
  `rawAgreementCount`, `serverActiveCount`, `rawActiveCount`, `invalidDateCount`)
  will say exactly which tariff typename his account uses and whether it is a
  client, `active:true`, or genuinely-upstream issue — then close the
  field-verification gate and update the reply/handover accordingly.
- After the IOG gate closes, resume the planned arc. Read
  `docs/handover/future-sprints.md` and `docs/handover/sprints-50-58-spec.md` for
  the dependency order, acceptance gates, and a copyable prompt for another model.
- Sprint 41's contract record is `docs/research/kraken-contracts.md` (now updated:
  the electricity-agreement `TariffType` is a 7-member interface — see the IOG
  follow-up section). Implementation remains original, based on public Octopus
  contracts.
- Release process (verified this session): bump `version` in `package.json`,
  `package-lock.json` (root + `packages[""]`) and `.homeycompose/app.json`, add a
  `.homeychangelog.json` entry, run `npx homey app build` to regenerate `app.json`,
  commit, push to `main` (auto-creates the tag + GitHub release via
  `homey-app-release.yml`), then `gh workflow run homey-app-publish.yml --ref main`
  to upload the App Store build. Keep `npm audit` green.
- Work on one sprint/incident at a time using a short-lived branch. Do not combine
  an unrelated incident fix, release bump, or App Store action with a feature sprint.
- **Strategic blueprint (21 Jul 2026):** a multi-model (GPT-5.6 Sol + Opus 4.8 + GPT-5.5)
  product & engineering review lives in `docs/blueprint/` — start at
  `docs/blueprint/00-index.md`; `01-executive-summary.md`, `14-engineering-backlog.md`
  (BL-01…BL-30), and `15-prioritised-roadmap.md` drive the next 6–12 months. It ingests
  and cross-references (does not replace) `ROADMAP.md` and the S50–S58 spec.

## IOG price-gap root cause FOUND + fixed — RELEASED as v1.0.18 (PR #29)

The long-standing IOG import price gap (community 156860; logs `3b8df610` etc.)
was root-caused: for Intelligent Octopus Go there are **no half-hourly REST unit
rates**, so the only price source is the account's GraphQL agreement — but
`KrakenClient.getActiveIogTariff` matched that agreement with a **strict exact
match on the STORED tariff/product code**, and the stale stored code (the very
reason REST is empty) discarded the account's real active `DayNight`/`FourRateEv`
agreement, so no price was ever produced. The fix relaxes matching to prefer an
exact match, else fall back to the account's single unambiguous active IOG-family
household agreement (rejecting export/Economy-7/ambiguous cases; fails closed on
none), adopts the resolved code (with an anti-ping-pong guard so REST can't revert
it), throttles the forced recovery to once/6h, and — for the "timeout" perception —
stops logging expected `BudgetError` **soft skips** as errors (they retain the last
value) across the device refresh and all pollers, plus lengthens the IOG-tariff
cache (6h; exponential backoff on a persistent null) so a broken account stops
paying a `core` Kraken token every 30 min. Tri-model design (Opus 4.8 + GPT-5.5 +
GPT-5.6 Sol) + dual review; 354 tests pass, lint+build clean.

**Release status:** shipped as **v1.0.18** — PR #29 (fix) → PR #30 (release-safe
docs-currency test) → PR #31 ("Prepare release v1.0.18", tag `v1.0.18` + GitHub
release) → the "Publish Homey App" workflow published it to the Homey developer
account. **Remaining manual step:** promote the uploaded build to the **Test**
channel in the Homey Developer dashboard, then share the Test link with Darren.

**Still OPEN — the IOG field-verification gate.** The fix is a strong, reviewed
hypothesis but is NOT yet field-confirmed by the affected account. If it recurs, the
new identifier-free price-gap diagnostic (`iogResolve`: activeAgreementCount /
dayNightCount / fourRateCount / exactMatchFound / fallbackUsed, plus
`iogFallbackResolved`) will say whether the account even exposes an active agreement
in GraphQL — if it doesn't, the issue is upstream (no client synthesis is possible)
and we fail closed with the advisory. Do NOT declare the incident fixed until Darren
confirms on the Test build. The drafted community reply to Darren is in
`docs/handover/darren-iog-reply.md`.

## IOG follow-up — the v1.0.18 fix was INCOMPLETE (root cause now nailed)

A fresh community log (156860, log `7c389d7e`, 21 Jul 2026) from the same account
showed the v1.0.18 build STILL blank: `iogResolve.activeAgreementCount:0`,
`dayNightCount:0`, `fourRateCount:0`, repeated `Octopus returned no rate covering
the current time`. v1.0.18's note read this as "upstream / no client synthesis
possible". **That conclusion was wrong**, for two compounding reasons found this
session (tri-model: Opus 4.8 + GPT-5.6 Sol + GPT-5.5, verified against the live
public GraphQL + REST endpoints):

1. **The diagnostic was ambiguous.** `activeAgreementCount` was measured AFTER the
   household+date filters, so `0` conflated three different causes: no agreement at
   all, an agreement of a typename we don't handle, or a date-window/parse problem.
2. **`getActiveIogTariff` only handled 2 of the 7 `TariffType` interface members.**
   Introspection of `https://api.octopus.energy/v1/graphql/` confirms `TariffType`
   is an INTERFACE with possibleTypes `StandardTariff, DayNightTariff,
   ThreeRateTariff, FourRateEvTariff, HalfHourlyTariff, PrepayTariff,
   GasTariffType`. The query only requested `DayNightTariff` + `FourRateEvTariff`
   fragments, so an IOG agreement of any other type got `__typename` but **no rate
   fields**, was dropped by `isHousehold`, and counted as `activeAgreementCount:0`.
   IOG (`INTELLI-VAR-22-10-14`) is a **single-register** product (one
   `standard_unit_rate`), i.e. a GraphQL **`StandardTariff`** whose single
   `unitRate` we were discarding — hence "Day rate still blank".

**The fix (this session) — conservative, fail-closed:**
- Extended the query + `build()` to RESOLVE all five household import typenames,
  but only to obtain the **live tariff/product code for adoption**. A new
  `AccountIogTariff.scheduleTrusted` flag is `true` only for `DayNightTariff` /
  `FourRateEvTariff` (which expose an explicit two-band household schedule).
  `StandardTariff` / `ThreeRateTariff` / `HalfHourlyTariff` are `scheduleTrusted:
  false`: we never fabricate a day/night split from a single rate, three bands, or
  arbitrary half-hourly rows.
- `intelligentGoBaseRates` adopts the live code (fixing the stale stored code for
  ALL typenames) and then, when `!scheduleTrusted`, returns null — deferring to
  the **authoritative REST half-hourly rows**, which recover on the adopted live
  code (IOG REST returns the real two-band day/night rows once the code is
  current). Only trusted DayNight/FourRateEv are ever synthesised.
- **Decisive census** added to `IogResolveDiagnostic`, computed from a SECOND
  unfiltered `all: electricityAgreements` alias alongside `active: true`:
  `rawAgreementCount` (unfiltered) + `serverActiveCount` (active:true) +
  `typenameHistogram` (by `__typename`) + `rawActiveCount` + `invalidDateCount`,
  all identifier-free, plus per-type active counts. This distinguishes: no
  agreement (`rawAgreementCount:0`), an `active:true` quirk (`serverActiveCount:0`
  but `rawActiveCount>0`), an unhandled/foreign typename (`typenameHistogram`), and
  a date-parse problem (`invalidDateCount>0`).
- Hardening: shared `dateStatus()` (empty/unparseable `validTo` now fails closed as
  invalid, not open-ended); `unitRates` guarded with `Array.isArray`; `app.ts`
  replays the census on cache hits (adoption still calls `invalidateIogTariff`).
- New fixtures + 7 tests (Standard / HalfHourly / ThreeRate resolution +
  untrusted-defer-to-REST + census disambiguation); 365 tests pass, tsc + eslint +
  `homey app validate --level publish` all clean. Tri-model design + review
  (Opus 4.8 primary; GPT-5.6 Sol + GPT-5.5 cross-checked the diagnosis AND the
  implementation — their mispricing-safety objections drove the fail-closed rework).

**Still to do:** ship as a new patch release, then have Darren install the Test
build and send one fresh log. The `typenameHistogram` will now say exactly which
typename his account uses — and `rawAgreementCount`/`serverActiveCount` will say
whether it's a client, `active:true`, or genuinely-upstream issue. Only then update
`docs/handover/darren-iog-reply.md` and close the field-verification gate.

**Release status:** shipped as **v1.0.20** — commits `e9a37b2` (fix) + `04c1d68`
(release bump) + `d552420` (brace-expansion audit fix) pushed to `main` (tag
`v1.0.20` + GitHub release auto-created by the release workflow). CI, Validate,
CodeQL and the "Publish Homey App" workflow all passed; **Build 20 / version
1.0.20** uploaded to the Homey developer account on 21 July 2026.
**Remaining manual step:** promote Build 20 to the **Test** channel at
https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy/build/20, then
share the Test link with Darren and ask for one fresh diagnostic log.

## IOG third pass — v1.0.20 was STILL incomplete; HalfHourly root cause nailed (S59 → v1.0.21)

Darren's v1.0.20 log (`78c9a84d`, 21 Jul 2026) was decisive:
`iogResolve.typenameHistogram: {StandardTariff:1, HalfHourlyTariff:1}`,
`rawAgreementCount:2`, `exactMatchFound:true`, `halfHourlyCount:1`, REST
`primaryCount:0`/`fallbackCount:0`. → His **import** agreement is a
**`HalfHourlyTariff`** (the `StandardTariff` is his **export** meter, correctly
filtered out of the household set). His stored code already matched exactly, so
v1.0.20's "adopt code, else defer to REST" deferred to a **permanently-empty REST
feed** → price never resolved → "Current tariff price is temporarily unavailable."

**Systemic root cause:** we kept treating GraphQL as a "code-adoption fallback" and
REST as the sole price source. For a HalfHourly IOG account the authoritative
half-hourly prices are **already in the agreement's own `unitRates`** (rows with
`validFrom`/`validTo`/`value`/`preVatValue` — like Agile REST rows). **v1.0.20
fetched those rows and threw them away.**

**The S59 fix (v1.0.21):**
- **Price-source unification:** a `HalfHourlyTariff` agreement's own `unitRates` are
  now a **first-class price source** — mapped directly to rate rows and priced via
  `rateAt(now)`. `AccountIogTariff` retains `unitRates` (only rows with a parseable
  `validFrom` + finite values; a missing start is dropped, never back-dated — fail
  closed). DayNight/FourRate synthesis unchanged; Standard/ThreeRate still
  adopt-code-then-defer.
- **Cache safety:** the IOG-tariff cache TTL is now bounded to the row horizon
  (5–30 min) for HalfHourly (dynamic series), not the 6h used for fixed rates.
- **Smart-charge clarity:** retitled the two confusable capabilities —
  `octopus_smart_charge` "Smart charge window" → **"Cheap-charge window (planned)"**
  (the app's price-based planner) and `octopus_dispatching` "Smart charging active"
  → **"Octopus smart-charging now"** (Octopus's live dispatch); the planner now shows
  **"—" (unknown)** instead of a misleading "No" when no current price is available
  (gated on `rateAt(this.rates)`), resolving Darren's "window: No vs active: Yes"
  contradiction.
- **Instrumentation:** census gains `halfHourlyRowCount` + `halfHourlyCoversNow` —
  one more log then proves the fix works vs "no rate exposed anywhere = genuinely
  upstream (escalate to Octopus)."
- Tri-model reviewed (Opus 4.8 orchestrator + GPT-5.6 Sol + GPT-5.5); two blocking
  issues they raised (null-`validFrom` fabrication; 6h cache staleness) fixed. 372
  tests pass (incl. HalfHourly pricing, null-`validFrom` drop, all-historical
  fall-through, stale-price smart-charge null); tsc + eslint + publish-validate clean.
- **Overlap:** S59 folds in the price-provenance slice of S53 (BL-15/R-017) and the
  smart-charge clarity slice of S57, and resolves blueprint risk R-008. The rest of
  the S50–S58 / blueprint roadmap is unchanged. Docs: `docs/research/kraken-contracts.md`
  IOG section updated; Darren reply drafted in
  `docs/handover/darren-iog-reply-v1.0.21.md`.

**Still OPEN — IOG field-verification gate.** Ship v1.0.21 → Test, then Darren's next
log confirms via `halfHourlyRowCount`/`halfHourlyCoversNow`. Do not close until confirmed.

> **RESOLVED 21 Jul 2026 — gate CLOSED.** Darren confirmed on v1.0.21 (log `c0da5fef`):
> stdout shows `Price-gap recovery: pricing from the account HalfHourly agreement rows
> (authoritative)` and his message "I think its working :)". The IOG "day rate blank"
> incident (community 156860) is fixed. **One follow-up question** from Darren: he expected
> **"Next price"** to be the IOG 23:30→05:30 cheap window — but `octopus_price_next` is the
> next **half-hour slot** (`rateAt(rates, now+30min)`), so it correctly shows the day rate
> during the day and flips to the ~7p rate in the half-hour before 23:30. Whether his
> half-hourly rows encode the overnight rate is visible in `octopus_price_min_today` vs
> `_max_today` (ask Darren). A dedicated "next cheap-window" indicator for IOG is a possible
> future UX enhancement (innovation catalogue). Reply drafted in
> `docs/handover/darren-iog-reply-confirmed.md`.

**Release status (v1.0.21):** commit `d1faa86` pushed to `main`; CI, Validate, CodeQL,
Create GitHub Release (tag `v1.0.21`) and the "Publish Homey App" workflow all passed;
**Build 21 / version 1.0.21** uploaded to the developer account on 21 July 2026.
**Remaining manual steps:** (1) promote Build 21 to the **Test** channel at
https://tools.developer.homey.app/apps/app/uk.co.zarb.octopusenergy/build/21; (2) post the
reply in `docs/handover/darren-iog-reply-v1.0.21.md` to community 156860 and ask Darren for
one fresh log. Confirm via the new census fields, then close the gate.

## Sprint 60 — Stability & privacy hardening (v1.0.22 / Build 22)

Delivered while awaiting Darren's v1.0.21 field confirmation (independent, low-regression).
Prioritised from the blueprint (`docs/blueprint/`): BL-01/02/03 + BL-10 + BL-11. Shipped as
**v1.0.22 / Build 22** (commits `6643c8f`→`959fc9e`; publish run 29849679021):
- **BL-02 (051c):** `AccountPoller.start()` jitters the first poll (0–15s) — no app-boot budget stampede.
- **BL-01 (051d/h):** identifier-free per-priority budget counters + a 1-hour system budget test.
  (Core-debt floor kept at `-CAPACITY`; a true reserved-core RATE ceiling (051b) is deferred.)
- **BL-03 (051e):** `OctopusClient.get()` short-TTL (10s) coalescing — dedupe concurrent + brief reuse,
  structured-cloned, bounded; overlapping refresh-cycle reads cost one request.
- **BL-10:** salted-opaque persisted keys (`lib/diagnosticsKey.ts`) for saving-sessions state/diagnostics
  + integration diagnostics, with lazy migration (always prunes the raw key). Pseudonymisation, not
  export-proof (salt shares the settings domain — documented). Settings UI now uses neutral labels.
- **BL-11 (051g):** repair propagates a rotated API key to sibling meters on the **same** account,
  QUIETLY (`device.reloadCredentials` — store + rebuild clients, no refresh, no budget reset); an account
  NUMBER change is not auto-propagated. `resetBudget` removed from `invalidateAccountCaches` (the
  account rate limit is key-independent — a rotation must not wipe the bucket/429 gate).

Tri-model reviewed (Opus 4.8 + GPT-5.6 Sol + GPT-5.5); three blocking issues (repair budget reset/burst,
account-change stranding, migration not pruning) fixed at root cause; final verdict no-blocker. 382 tests
pass; tsc + eslint + `homey validate --level publish` + `npm audit` clean.
**App Store submission (in progress):** Build 22 (v1.0.22) is being promoted to Test then submitted for certification → Live via the Homey Developer dashboard (chosen 21 Jul 2026: straight to certification/Live). Supersedes Build 21.
**Deferred (tracked):** true reserved-core rate ceiling (051b); the cache-generation guard for stale
in-flight writes (blueprint BL-08/R-004); a full app-level Kraken budget integration sim.

## Post-v1.0.18 roadmap (Sprints 50–58) + S50 delivered

A tri-model (Opus 4.8 + GPT-5.5 + GPT-5.6 Sol) read-only evaluation of the whole app
plus fresh Octopus research produced a 9-sprint roadmap (S50–S58) — now recorded in
`ROADMAP.md` ("Sprints 50–58"), with the **full task-level spec (requirements, per-sprint
tasks, concerns, risks, dependencies, files, tests) in `docs/handover/sprints-50-58-spec.md`**
and the raw per-bug evidence + "do NOT do" list in the session `plan.md §15`.

**Sprint 50 — Stability bug-bash: DELIVERED (unreleased), branch `fix/s50-stability-bugbash`.**
Three verified P0/P1 stability bugs fixed, all ID/manifest/version-neutral:
- **A. Octoplus cache freeze** — `KrakenClient.getOctoplusSessions` memoised the fetch
  promise per-account with NO TTL on a long-lived client, so the 15-min Saving Sessions /
  Free Electricity poller returned the first cycle's data forever (and could cache a rejected
  promise). Now a 10-min TTL + clear-on-reject; the two Octoplus getters still share one
  fetch per cycle.
- **B. Settings dispatch status blank** — settings read the nonexistent per-account
  `dispatch_diagnostics_v1`; the poller writes the `v2` aggregate `{accounts, activeAccounts,
  plannedWindows, errors, lastAttempt}`. Settings now render that aggregate (safe DOM APIs).
- **C. Two dispatch truth models could disagree** — the `octopus_dispatching` capability used
  the legacy account-scoped `getCachedPlannedDispatches` (extra F0 budget; could stay `true`
  after a failed poll) while the `dispatch_active` condition used the reconciled `DispatchPoller`.
  The capability now reads the reconciled, clock-accurate `app.getDispatchView(account).activeNow`.
  Review-driven follow-up: `DispatchPoller.isActive()` and the v2 `activeAccounts` count now also
  recompute active-now against the clock (via `getAccountView`) so capability + condition + settings
  always agree; the now-orphaned per-device `dispatches` integration diagnostic is pruned on flush.

Cache-TTL audit: all `app.ts` caches already carry `ts`+TTL+inflight guards; octoplus was the
only gap. Dual-model review (GPT-5.5 + GPT-5.6 Sol) confirmed A/B/C correct; both P2 findings
fixed. 358 tests pass; lint + build + Homey publish-validate green.

**Deferred to S51** (same credential/budget area): account-wide repair credential propagation;
F0 core-cap / token single-flight + startup jitter; the CI Node-runtime SHA re-pin (its own
maintenance PR). **IOG v1.0.18 field-confirmation remains the external gate** (awaiting Darren).

## Active investigation — import current-price gap (`1.0.17` Test candidate)

- A user (Darren) on community topic 156860 reported an import electricity meter
  still showing a connection problem and blank price on `1.0.13`, while the Mini
  live readings and other integrations worked. Replacing the device reproduced the
  price failure immediately (deterministic — points away from stale device state).
- The fresh `1.0.15` diagnostic identifies an `IOG` import product for which
  both public REST rate requests return zero rows. Rediscovery and the product
  variant lookup return no alternative. The Test build's advisory/availability
  and points-backoff behavior worked as designed.
- What `1.0.15` changed for this incident:
  - A price-only gap no longer raises the generic connection alarm; it shows a
    non-blocking advisory and the device stays available (`refreshHealthDecision`,
    `setHealth`). This directly answers "shows a connection error in the status".
  - Guarded product-derived tariff-variant recovery: if rediscovery returns the
    same tariff code, it tries the code the product advertises for the meter's
    region/register count, reverting on failure (targets a variant mismatch).
  - Privacy-safe `price-gap diagnostic (no identifiers)` log line records row
    counts, open-ended counts, and day-only validity bounds so the next report
    distinguishes variant-mismatch vs closed-agreement vs upstream gap.
  - Octoplus points `Unauthorized.` no longer logs every cycle: it is treated as
    an unsupported field (null) with a 24 h backoff.
- The sanitised evidence, ranked hypotheses, and the decision tree for reading a
  fresh diagnostic are in `docs/reviews/import-price-gap-handover.md`.
- Sprint 41 adds a narrowly guarded production recovery: a matching current
  GraphQL `DayNightTariff` or `FourRateEvTariff` can supply IOG's household base
  day/night rates. It requires exact tariff and product identity and fails closed
  for mismatches, malformed rates, unsupported unions or GraphQL failure. Dispatches
  are not overlaid because the legacy account response does not prove device,
  SMART/BOOST type or settlement price.
- This candidate is included in Homey Build 17 and is not confirmed on Darren's
  account. Build 17 is under certification review, but do not claim the incident
  fixed until the affected account verifies it.
- A model-neutral review prompt is in
  `docs/reviews/import-price-gap-analysis-prompt.md` for independent analysis.
- Community post 14 promises a Test-build follow-up. Build 17 is now available at
  https://homey.app/a/uk.co.zarb.octopusenergy/test/ but the follow-up reply has
  been drafted but is not confirmed as posted. The approved draft tells Darren
  that the Test build adds guarded legacy/four-rate IOG recovery, asks him to keep the
  existing device, and requests confirmation or a fresh diagnostic while blank.
  Do not report the post as published unless the user confirms it or the forum
  visibly shows it.

### Draft reply to Darren

```text
Hi Darren,

Thank you again for the diagnostics and for helping test this.

I've now published version 1.0.17 to the Homey Test channel. It adds guarded
support for the newer Intelligent Octopus Go four-rate tariff contract identified
during the investigation, while keeping household and EV-specific rates separate.

You can install it here:
https://homey.app/a/uk.co.zarb.octopusenergy/test/

Please keep your existing Electricity Meter device rather than deleting and
pairing it again. Once updated, could you let me know whether the current household
price now appears?

If it remains blank, please submit another diagnostic while the price is missing
and include the approximate time. That will show whether your account exposes the
expected tariff contract or another variant we still need to handle.

Thanks again for your patience and detailed feedback. It has been extremely useful
in narrowing this down.
```

## Sprint 40 security reconciliation

- PR #3 selectively reconciled the useful parts of the superseded security PR.
- API and pairing requests now enforce HTTPS and trusted origins, follow redirects
  manually, redact upstream error bodies, and honour bounded `Retry-After` delays.
- Pagination validates each next URL, rejects repeated URLs, and has a 50-page cap.
- Pairing state is isolated per Homey pair session.
- The existing serial-aware transactional repair lifecycle remains intact.

## Sprint 41 Kraken contracts and IOG recovery

- Merged research PR: #10; merged production-completion PR: #11.
- Contract dossier: `docs/research/kraken-contracts.md`.
- Synthetic fixtures: `test/fixtures/kraken/`; a test rejects credential-shaped
  content and any fixture identifier not visibly prefixed `synthetic-`.
- Public schema research covers Home Mini telemetry, electricity tariff unions,
  smart devices, account/device dispatches and relative-price ownership.
- REST remains authoritative for meter identity, consumption, rate history and
  billing. GraphQL is operational/enrichment data except for the exact-match,
  fail-closed IOG household-base recovery.
- David Piper's GPL-3.0 repository was reviewed as prior art at commit `1042af3`.
  No code, query text, fixture, name or algorithm was copied/adapted. Private
  correspondence is not reproduced in this public repository.
- Sprint 43 owns device-aware SMART/BOOST and settlement semantics; Sprint 44 owns
  effective-price Flows. Sprint 41 intentionally does not infer discounts from
  ambiguous account-level dispatch windows.

## Sprint 49 Trust & Polish (DELIVERED, unreleased)

On branch `feat/sprint-49-trust-polish` (PR pending). A consistency/docs/confidence
pass over the Sprint 42-47 arc — **no new data features, no new capabilities, no
Flow-ID changes, no version bump (stays 1.0.17)**.

- **F1 provenance everywhere:** all six widgets now render one shared, namespaced
  provenance badge (`.prov-badge` + `b-current/stale/unknown/estimated` — namespaced
  to avoid colliding with the price/carbon *level* `.badge`). `freshnessHtml(d,
  sourceLabel)` shows "Device refresh · Current/Stale/Unknown · age"; a connection
  problem is never shown as Current. App-derived recommendations (cheapest/peak slots)
  and the carbon forecast carry an explicit **Estimated** badge; published forward
  tariff rows (timeline/agile price rows) are NOT mislabelled as estimates.
- **F1 vocabulary (important):** `Reading<T>.state` has exactly three values —
  `current | stale | unknown`. `estimated | planned | finalised` are *presentation*
  provenance labels, NOT `Reading.state` values; docs and code must not conflate them.
- **Settings consistency + safety:** added the missing "Intelligent dispatch status"
  heading; relabelled the S44 toggle to "Show estimated IOG household rate in the
  Summary widget"; rebuilt the billing-summary list with `textContent`/DOM nodes
  instead of `innerHTML` (defense-in-depth against injected account/period/confidence
  strings). No settings keys added or changed.
- **Machine-checked consistency:** `test/ui-consistency.test.js` (node:vm evaluates the
  real `freshnessHtml`/`esc` per widget: current/stale/problem/unknown mapping +
  escaping of malicious input; asserts the namespaced badge and the estimate-vs-
  published distinction; asserts settings has no dynamic `li.innerHTML`) and
  `test/docs-currency.test.js` (README is 1.0.17, lists the six S47 card IDs, and the
  IOG gate stays "not field-confirmed").
- **Docs:** README refreshed to 1.0.17 with the S44 toggle + S47 advanced cards;
  ROADMAP row 7 marked delivered; this section added.

### Community feedback loop (Intelligent Octopus Go price-gap incident)
- Topic: community.homey.app t/156860. The reply to the reporter was drafted but must
  not claim the incident fixed until an affected account confirms on Build 17.
- When collecting a report: record build/version, date, tariff/register type, and
  whether the household price appeared; request only the privacy-safe diagnostic while
  the failure is visible; never request re-pairing or raw identifiers; do not treat
  "no new report" as confirmation.

### GitHub Actions Node-runtime maintenance (tracked, not done here)
- All workflow actions remain pinned to full 40-char SHAs (guarded by
  `test/release-security.test.js`). GitHub warns that `actions/checkout@v4` /
  `actions/setup-node@v4` run on the deprecated Node 20 action runtime.
- **Do this in a SEPARATE, SHA-pinned maintenance PR** (not a docs/UI sprint):
  re-pin checkout/setup-node to their newer 40-char SHAs (keep the `# v5` comment
  format), then re-run `release-security`, the full suite, and `homey app validate`.
  Never unpin to a floating tag. Not changed in Sprint 49 to keep the supply-chain
  change independently reviewable.

## Sprint 47 planner and tariff analytics (DELIVERED, unreleased)

On branch `feat/sprint-47-planner-analytics` (PR pending). Two new PURE, fully
unit-tested modules: `lib/planner/tie.ts` (TieStrategy earliest/latest/random with
a seeded deterministic RNG — FNV-1a + mulberry32; tie-aware contiguous
`selectCheapestWindow`/`selectExpensiveWindow` and non-contiguous `selectExtremeSlots`;
`planEnergy` returning a complete plan or null, never partial; `energyWeightedAverage`)
and `lib/analytics/priceAnalytics.ts` (`coveringRows` exact-tiling check;
`analysePriceWindow` duration-weighted average + median/quartiles + negative/spike
counts + relative off-peak share; `classifyBand` negative→spike→low→high→typical by
duration-weighted midrank; `spikeThreshold` = Q3 + max(1.5·IQR, 5p);
`estimatePlanSavings` vs a uniform-window baseline with pct null when baseline≤0;
`lowPriceEnergyShare`). Negatives are never clamped anywhere. Thin device adapters
(`findExtremeSlotAdvanced`, `planAdvanced`, `analysePriceDay`, `currentPriceBand`,
privacy-safe `plannerSeed` that hashes — never embeds — the device id). SIX new
additive, opt-in Flow cards (electricity `find_cheapest_slot_advanced`,
`plan_charge_advanced`, `analyse_price_day`, `relative_price_band_is`; export
`find_peak_export_slot_advanced`, `plan_export_advanced`); every existing card/ID/token
byte-unchanged; every output an explicitly-labelled estimate; nothing written to a
capability. Relative metrics declare window/population/boundary/tie-rule and fail closed
on an incomplete day (per docs/research/kraken-contracts.md). Driver compose ↔ app.json
kept byte-consistent and guarded by the new `test/driver-manifest-parity.test.js`. NO new
capabilities, NO version bump. Tri-model design (Opus 4.8 + GPT-5.5 + GPT-5.6 Sol) + dual
review; 305 tests pass, lint+build clean. Deferred (documented): a plan-token round-trip
condition and Economy-7 schedule materialisation. Next per the spec is Sprint 49 (Trust &
Polish).

## Sprint 44 dispatch and effective-price Flows (DELIVERED, unreleased)

On branch `feat/sprint-44-effective-price` (PR pending). New pure
`lib/effectiveRate.ts` (`computeEffectiveRate`) exposes an OPT-IN, confidence-tagged
ESTIMATED effective rate for Intelligent Octopus Go. Core honesty rule: for a
whole-home import meter the estimated effective rate EQUALS the authoritative
household base in every case — guaranteed 23:30-05:30 window = whole-home off-peak
(high), bonus SMART = EV-only benefit so household stays at base (medium), BOOST =
no assumed discount (low), unknown tariff/base = `null`. It is never below base,
never an EV rate, always `estimated:true`/`settlement:false`. EV peak/off-peak and
the midday-to-midday allowance window are surfaced SEPARATELY (never folded in). The
finalised previous half-hour rate is REST-authoritative only — `rateSource` tracking
in `OctopusMeterDevice` blocks the IOG GraphQL base-schedule fallback from ever being
presented as "finalised". Surfaced via the summary widget's `effectivePrice` hook
(`getEffectiveRateView`, no manifest change) with Estimated/confidence/REST badges,
all `esc()`-routed. Two new truthful app-level Flow triggers — `dispatch_cancelled`
and `dispatch_changed` (reschedule) — fire only on a successful non-stale poll
(`wasSeeded` + `lastNextKey` gating); `dispatch_started` gains a `type` token and
`dispatch_completed` a `delta` token; all existing dispatch Flow IDs preserved.
Shared, budgeted `app.getCachedIogTariff` (30-min TTL + inflight dedup, invalidated
in `invalidateAccountCaches`) dedupes the price-recovery and effective-rate reads —
no new polling cadence. `.homeycompose/flow/**` <-> `app.json` kept byte-consistent
and guarded by `test/manifest-parity.test.js`. NO new capabilities, NO version bump.
Tri-model design (Opus 4.8 + GPT-5.5 + GPT-5.6 Sol) + dual review; 225 tests pass,
lint+build clean. The `price_finalised` trigger and a standalone effective-rate Flow
condition were deliberately DEFERRED to Sprint 47 (a "finalised" trigger risks reading
as settlement). Next per the spec is Sprint 47 (planner + tariff analytics).

## Sprint 46 live-energy presentation and widgets (DELIVERED, unreleased)

On branch `feat/sprint-46-live-energy` (PR pending). Plumbing:
`DispatchPoller.getAccountView` (deviceId-free, clock-accurate snapshot + recent
finalised), `app.getDispatchView`, `OctopusMeterDevice.getLiveDemandView` (import/
export derived from the single signed Home Mini net reading; null-not-zero when
unavailable) and `getDispatchView`. The summary widget shows a live-power block,
planned-vs-finalised dispatch (finalised = "not a billed rate or settlement"), and
F1 provenance badges — all routed through `esc()`. `measure_power`/Homey Energy
unchanged; EV/household effective pricing deferred to Sprint 44 (inert `effectivePrice`
hook). Tri-model design + dual review (consensus P1: a stale window is never shown as
active). 189 tests pass; no new capabilities/IDs; no version bump. The per-widget badge
rollout (price/agile/carbon/export/timeline) continues on this plumbing. Next per the
spec is Sprint 44 (dispatch/effective-price Flows, scoped down).

## Sprint 45 billing-period summary (DELIVERED, unreleased)

On branch `feat/sprint-45-billing-summary` (PR pending). New pure `lib/billing/`
engine (tz, period, aggregate, project) computing "this billing period so far":
import cost + standing + export value + net, with a run-rate projection and
confidence bands always labelled estimated (F1). Period from a user `billing_day`
app setting (else calendar-month fallback, low confidence), DST-safe.
`OctopusMeterDevice.refreshBillingSummary` (import electricity, incl. export meter
lookup) persists a masked, identifier-safe `billing_summary_v1`; a settings-page
section shows it. No new capabilities/Flow IDs; no version bump; REST-authoritative,
restart-safe. Tri-model design (Opus 4.8 + GPT-5.5 + GPT-5.6 Sol) + review; 182 tests
pass. Next per the spec is Sprint 46 (live-energy presentation & widgets).

## Sprint 43 device-aware dispatch truth model (RELEASED TO TEST)

Merged through PR #21 and included in `v1.0.17` / Homey Build 17. New pure `lib/dispatch/`
core (types, deviceModel, reconcile state machine), device-scoped
`getDevices`/`getFlexPlannedDispatches` + `getCompletedDispatchWindows` (all via the
F0 budget), and a rewritten `DispatchPoller` that drives the existing
`dispatch_started/ended/completed/active` Flow cards from honest reconciled state.
A vanished planned window is cancelled only on a successful poll; a failed poll
retains prior state (never fabricates a cancellation/ended edge). Completed dedup
uses a high-water mark. Aggregate identifier-free `dispatch_diagnostics_v2`. No
price/effective-rate logic (Sprint 44). Dual-model design (Opus 4.8 + GPT-5.5) +
GPT-5.5 review; 167 tests pass; lint + build clean; no version bump. Next per the
spec is Sprint 45 (billing-period summary).

## Sprint 42 shared Kraken budget and live-data poller (RELEASED TO TEST)

Merged through PR #20 and included in `v1.0.17` / Homey Build 17. Implements Foundation
F0 — one account-scoped Kraken request budget (`lib/KrakenBudget.ts`) enforced inside
`KrakenClient.post()`, with core/live/best-effort priorities and a 429 backoff gate —
plus a shared, subscription-based live-demand source (`lib/LiveDemandSource.ts`) with
an internal freshness struct (`lib/freshness.ts`, F1). Electricity live power now uses
the shared source instead of a 30s-per-device timer, fixing a latent throttling bug.
New app setting `live_demand_cadence_s` (60/120/300s, default 120). No version bump;
145 tests passed at sprint merge; the combined release passes 167. Designed and
reviewed with Claude Opus 4.8 + GPT-5.5. Spec:
`docs/handover/sprints-42-48-spec.md`. Field-verify the shared polling and request
budget behavior in Build 17 before treating it as proven in production.

## What v1.0.15 contains

Fixes and diagnostics for the import current-price gap and Octoplus points
(community topic 156860, posts #11–#12). Delivered via PR #5 and released in PR #6.

- Import price-only degradation is now surfaced as a non-blocking advisory
  (`setWarning`) instead of the generic connection alarm; the device stays
  available. `alarm_generic` is reserved for genuine connectivity/auth failures
  (`refreshHealthDecision`, `setHealth`). This is intentional: it does NOT revert
  to the pre-1.0.10 behaviour of showing a stale price as current.
- Guarded product-derived tariff-variant recovery (`tryProductVariantRecovery`):
  after same-code rediscovery, tries the tariff code the product advertises for
  the meter's region and register count, retries the price refresh once, and
  reverts the stored tariff code if the retry still fails (never persists an
  unverified guess).
- Privacy-safe price-gap diagnostic (`logPriceGapDiagnostic`): logs fuel, role,
  register, product family, dynamic flag, primary/fallback row counts, open-ended
  counts, and day-only validity bounds — no credentials, identifiers, tariff
  codes, or raw bodies.
- Octoplus points `Unauthorized.`/enrolment errors are treated as an unsupported
  field (`getOctoplusPoints` returns null via `isUnsupportedFieldError`) with a
  24 h backoff and a single log line; genuinely transient errors are re-thrown and
  capped to hourly retries.
- Fixes the `Update Homey App Version` workflow to sync `package.json` (and its
  lockfile) to the bumped version, so automated release PRs no longer fail the
  manifest-version test.
- Root cause of the missing current rate for the affected tariff is still open —
  see the Active investigation section and the incident handover doc.



- Adds the missing custom Repair views for electricity, gas, and export meters.
- Makes Repair wait for in-flight work, apply credentials transactionally with
  rollback, clear account-scoped caches, and discard a cached Home Mini device id.
- Validates manual meter identities and verifies account credentials before a
  manually entered meter can be paired.
- Shares Kraken clients and dispatch requests per account, deduplicates concurrent
  requests, and bounds app-level caches.
- Adds privacy-safe per-integration diagnostics and device freshness state without
  exposing API keys, full account numbers, meter numbers, or serials.
- Stops plunge-price triggers and notifications repeating for every consecutive
  negative-price slot.
- Requires both price and carbon data for the Flow condition that promises both
  thresholds.
- Prices partial final EV charge slots using only the requested energy.
- Discovers real regional tariff codes from Octopus product metadata when
  comparing tariffs, including Economy 7 and gas tariff tables.
- Prevents stale widget settings from silently displaying another meter and
  escapes user/upstream text rendered by widgets. Widgets now expose stale or
  unhealthy data, accessible live regions and controls, and resilient long names.
- Updates user-facing Free Electricity wording to Octopus Power Up while keeping
  the existing Flow IDs for compatibility.

## What v1.0.13 contains

- Keeps an otherwise reachable meter available when only its current price is
  temporarily missing; authentication still fails immediately and transient
  total outages require three consecutive refresh failures.
- Falls back to one bounded page of recent rates when a narrow date window omits
  a long-lived fixed or non-dynamic tariff rate.
- Rediscovers the active tariff and retries a failed price refresh once.
- Updates Octoplus points to the current `loyaltyPointsBalance` GraphQL contract.
- Moves Saving Sessions and Power Up events to Octopus's current authenticated
  backend schema and separates `TURN_DOWN` from `TURN_UP` events.
- Records redacted Saving Sessions poll diagnostics in the Homey app settings.

## What v1.0.12 contains

- Links the App Store listing to the public Homey Community support topic.
- Adds searchable tags for tariffs, meters, prices, gas, solar, and export.
- Removes App Store links to the private development repository.

## What v1.0.11 contains

- Adds Homey's native optional PayPal donation metadata for PayPal.me user
  `zarbie`.
- Homey only displays the Donate button for non-verified developers.

## What v1.0.10 contains

Sprints 33-39 completed the bug-bash hardening phase:

- Current Agile/export slots remain eligible in cheapest/peak "now" decisions.
- Contiguous plans reject missing half-hours and incomplete charge plans.
- Refresh locking is generation-safe; Carbon API calls have timeouts and retries.
- Empty current-rate responses make the device unhealthy instead of preserving a
  stale price as healthy.
- Saving Sessions and dispatch polling are isolated per Octopus account.
- Device repair refuses to silently bind to a different meter identity.
- GitHub Actions are pinned to immutable commits with explicit permissions.
- Authenticated Octopus pagination cannot leave the configured API origin.
- Balance requests are deduplicated and expensive reporting calls are cached.
- Standing charges use historical daily rates; deadlines are DST-aware.
- Device, poller, Flow-contract, repair, and release-policy tests were added.

## Architecture map

- `app.ts`: app-level Flow registration, bounded account clients/caches, pollers.
- `lib/OctopusClient.ts`: authenticated Octopus REST client and pagination.
- `lib/KrakenClient.ts`: Octopus GraphQL/Kraken account and smart-device calls.
- `lib/OctopusMeterDevice.ts`: shared refresh, pricing, consumption, reporting,
  planning, health, and scheduling behavior.
- `lib/OctopusMeterDriver.ts`: discovery, pairing, and identity-safe repair.
- `lib/AccountPoller.ts`, `DispatchPoller.ts`, `SavingSessionsPoller.ts`:
  account-scoped background event polling.
- `drivers/`: electricity, gas, and export specializations and Flow listeners.
- `widgets/`: Agile, price, carbon, export, summary, and timeline widgets.
- `.homeycompose/`: source manifests for capabilities, flows, drivers, and app data.
- `test/`: pure logic plus device, poller, repair, Flow, and release regressions.

## Invariants and decisions

- Node.js 22 or newer is required.
- `package.json`, `package-lock.json`, `.homeycompose/app.json`, and generated
  `app.json` must carry the same release version.
- Homey's publisher updates its own manifests and changelog but does not update
  npm package metadata. The `Update Homey App Version` workflow now includes a
  "Sync package.json version" step that reconciles `package.json` and
  `package-lock.json` automatically; a manual `npx homey app publish` still
  requires you to sync npm metadata yourself, rerun tests, commit, and push.
- API keys and account numbers belong only in Homey's device store. Never place
  real credentials in logs, screenshots, fixtures, issues, or documentation.
- Repair must preserve MPAN/MPRN and serial identity. A replacement meter should
  be added as a new device rather than silently changing an existing device.
- App-level clients, Saving Session state, and dispatch state must remain keyed by
  account; cached credentials must be invalidated when an API key changes.
- Price-window helpers must include an active slot where appropriate and verify
  actual half-hour adjacency before calling a block contiguous.
- Import and export devices expose only the cumulative direction they measure.
  Do not add fake zero-value capabilities to silence validation warnings.

## Expected warnings

Homey publish validation reports exactly two accepted warnings:

- Electricity is cumulative import-only and lacks an exported capability.
- Export is cumulative export-only and lacks an imported capability.

These are intentional and documented in the README. Any additional warning or
validation error should be investigated.

## Release runbook

1. Confirm a clean worktree and aligned versions in `package.json`,
   `package-lock.json`, `.homeycompose/app.json`, `app.json`, and `.homeychangelog.json`.
2. Run `npx homey app build`, `npm test`, `npm run lint`, and `npm audit --omit=dev`.
3. Run `npx homey app validate --level publish`.
4. Install on the local hub with `npx homey app install`. Do not default to
   `--clean`; it returned a generic `Missing File` error for v1.0.35 while the
   normal packed install succeeded.
5. Smoke-test affected devices, widgets, and representative Flows.
6. Update the handover, roadmap, learnings, and repository instructions.
7. Commit and push the implementation and release metadata.
8. Dispatch `homey-app-publish.yml` on `main`.
9. Confirm the Homey build ID plus the GitHub tag and release.
10. In Homey Developer Tools, promote the build to Test/Live and submit it for
    certification when appropriate.

## Release automation

- `Update Homey App Version` (`homey-app-version.yml`, manual `workflow_dispatch`)
  bumps the manifests + changelog, syncs `package.json`, validates, and opens a
  `release/vX.Y.Z` PR.
- `Create GitHub Release` (`homey-app-release.yml`) triggers on push to `main`,
  reads the version, and creates the annotated tag + GitHub release when missing.
- `Publish Homey App` (`homey-app-publish.yml`, manual `workflow_dispatch`)
  publishes the build to the Homey App Store (requires the `HOMEY_PAT` secret,
  which is configured).
- GitHub currently warns that the pinned checkout/setup-node actions target the
  deprecated Node 20 action runtime and are being forced onto Node 24. The
  warning did not affect Build 35, but the pinned actions should be reviewed in
  a separate maintenance change when upstream releases compatible revisions.
- CAVEAT observed on 19 July 2026: merging a release PR via the `gh` CLI did NOT
  emit the `push` event that triggers `Create GitHub Release` (merging via the
  GitHub web UI does). If a release PR is merged from the CLI, create the tag and
  release manually: `git tag -a vX.Y.Z -m "Release vX.Y.Z" <sha> && git push
  origin refs/tags/vX.Y.Z` then `gh release create vX.Y.Z --verify-tag --title
  vX.Y.Z --generate-notes`. `v1.0.15` was created this way; the automated release
  workflow successfully created `v1.0.16` after PR #14 merged.

## Next actions

1. Ask Darren to install Build 17 / `1.0.17` from the Test link without replacing
   the existing device.
2. Ask for one fresh diagnostic while the price is blank, or confirmation that the
   current household price now appears, plus the exact tariff/register type.
3. Read the `price-gap diagnostic (no identifiers)` and IOG recovery output while
   Build 17 proceeds through certification; do not claim the incident fixed before
   affected-account confirmation.
4. If the price remains blank, inspect the newly observed sanitised contract shape
   and extend fixtures before changing matching or fallback safeguards.
5. After production approval, announce `1.0.17` in the community support topic.
6. Continue monitoring the advisory/health behaviour and community feedback.
7. Smoke-test Repair for one electricity meter plus gas/export where available;
   confirm invalid credentials leave the existing device unchanged.

## Useful release commits

- `98ad3fc` - bug-bash hardening implementation.
- `6ac139f` - Homey version bump and tag for `v1.0.10`.
- `0c87ef9` - npm metadata synchronized to `1.0.10`.
- `a13f413` - meter recovery and current Octoplus integrations for `v1.0.13`.
- `43b4af3` - Sprint 40 API and pairing hardening.
- `f2d08f9` - import price-gap fixes, points backoff, diagnostics, guarded
  variant recovery, and price-only advisory health state (PR #5).
- `16e5143` - `v1.0.15` release: version bump, changelog, version-workflow fix (PR #6).
- `1075391` - `v1.0.16` release and Homey Build 16 source (PR #14).
- `69e2fdc` - Build 16 Test deployment and field-verification handover (PR #15).
- `d7b1bac` - `v1.0.17` release and Homey Build 17 source (PR #22), including
  Sprints 42-43 and the Free Electricity (Power Up) Flow wording.
