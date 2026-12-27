# Octopus Energy roadmap

Last updated 26 December 2026

## Current Status and Direction

Current next actions supersede historical candidate/deploy/reply notes below:

Review the [Sprints 17–21 candidate and examples](reviews/home-assistant-sprints-17-21.md)
based on v1.0.47 (`e9703e7`). The existing tag excludes these fixes. The
next decision is a PR for review and CI. Any later release, installation
or real notification check needs separate approval.

| Sprint | Implemented offline | Evidence still needed |
| --- | --- | --- |
| 17 | Confirmed Power Up, Power Down and Happy Hour eligibility | Provider booking and award fields, notification timing |
| 18 | Standard Go night and day reporting | Matched settled readings and notification-only 07:30 trial |
| 19 | Half-hour costs, matched tariff replay and forecast weighting | Native widget layout and representative data |
| 20 | Cumulative appliance cycle tracker | Known submeter cycle across a price boundary |
| 21 | Saved single-run programmes and advisory Flow cards | Notification timing and real correction behaviour |

These numbers follow [Sprints 12–16](reviews/community-sprints-2026-12.md)
and are separate from the historical S73–80 series.

Sprint 4 merged in PR #75
and Sprint 3 merged in PR #74. A later authorised Intelligent
Go test should verify the named target in Homey’s Flow editor and compare the
provider-confirmed result with the physical charger. Sprint 2 has merged in
PR #73. Capture meter totals and timestamps before any installation to assess
continuity. Historical undercounts require separate evidence.

At the earlier Octopus Go device check, Homey reported
current Go rates and lists the Electricity Prices widget and its dashboard
instance. Visual verification of the overnight block remains open. Review
any existing Flow using the Optimiser before exercising it on hardware.

1. Await the new v1.0.44 reporter diagnostic/support snapshot. Approved Test reply
   sent and verified: do not resend. Inspect candidate counts/response time ranges
   before changing meter discovery or API queries.
2. After Homey throttling clears, verify local cached price/meter recovery and
   full pre/post fingerprints with scoped read-only checks. Installation did not
   close this gate. Stop rather than retry through throttling.
3. Then remaining UI/requester/IOG-night/unsupported-tariff acceptance and S77/S78
   maintenance. S79/S80 remain optional; no automatic Live/physical clearance.

See [cross-machine takeover](handover/cross-machine-takeover.md). The chronological
notes below describe dated stages, not new instructions.

28 October: recovery/evidence PR #66 and release PR #67 merged for v1.0.44.
User authorised Test publication and local Pro installation with preservation
checks; no Live/Flow/battery authority. Reporter acceptance remains separate.
See [actual delivery/field gates](handover/recovery-and-mini-evidence.md).
Build 44 is verified Test and installed v1.0.44 enabled/not crashed on Pro.
Local recovery and reporter diagnosis remain separate acceptance gates.

28 October priority: validate/deploy the local 403 recovery candidate and collect
bounded Mini response evidence for the still-affected reporter. Keep these tracks
separate. The source patch retains 401 credential protection, migrates legacy 403
locks to capped scheduled retries and adds no timers. Diagnostic additions retain
first-found discovery and existing requests; no guessed meter switch or freshness
relaxation. See [two-track execution](handover/recovery-and-mini-evidence.md).

28 October delivery update: sample-selection fix merged through PR #63 and
released as v1.0.43 through PR #64. 787 tests and release validation pass; Test
delivery is authorised, not certification/Live. The existing reporter's recovery
still requires a retest; the reproduced selector defects are not proven as his
root cause. See [delivery record](handover/mini-sample-selection.md).
Build 43 is now verified Test (publish `40611698045`); Build 41 remains Live.
Next is a separately approved tester reply and v1.0.43 field diagnostics.

28 October: new v1.0.42 reporter evidence received and reviewed; polling works,
selected telemetry is mostly stale. Latest-sample malformed-date/row selection
fixes are validated with 787 tests but unreleased; affected-account cause/recovery
not proven. Next gate is review/CI and separately authorised Test delivery, then
field evidence. No polling increase or freshness relaxation. See
[sample-selection investigation](handover/mini-sample-selection.md).

Mini field recovery remains open after the v1.0.41 throttle-handling release.
A new quiet-path diagnostic candidate distinguishes subscription, discovery,
cooldown/budget skips, empty or invalid telemetry, stale samples and capability
writes. It adds no provider cadence and keeps support readback cache-only.
See [implementation and pending field/release gates](handover/mini-quiet-diagnostics.md).
The user subsequently authorised merge and Test delivery as v1.0.42, not Live or
certification. Field diagnosis and sustained recovery remain open. Build 41 was
already Live at the fresh 27 October portal readback; no promotion performed here.

27 October: approved follow-up sent to J273 and verified, with the v1.0.42 Test
link and diagnostic instructions. Next action is to review his fresh report and
optional Settings support snapshot when received. Waiting for diagnostics and
field feedback, not cleared for recovery/closure or Live promotion of v1.0.42.

Urgent reliability priority: Mini live-demand GraphQL throttling recovery.
The 23 October candidate shares the HTTP-429 cooldown for HTTP-200 throttle
errors, retains stale last-known readings/timestamps, and explains automatic
background recovery in Summary. No new request cadence or account reset.
See [execution and release/reporter gates](handover/mini-throttle-recovery.md).
An affected Mini account must confirm sustained recovery on the Test build;
synthetic tests and zero automatic crash counts do not close this gate.

9 October maintenance/support extension: dependency migration, full-audit CI gate,
independent Summary metric badges and opt-in support preview/download implemented
with 742 passing tests. Full and production audits clear. This is scoped S77/S78
progress, not their full closure. Combined release/Pro/Test delivery is verified
as v1.0.40 / Build 40, with green CI/CodeQL and an independently responding cached
support API. Meter/settings/Flow fingerprints are unchanged. Actual UI/event and
physical gates stay open. Build 38 remains Live. See
[execution and acceptance checklist](handover/maintenance-freshness-support.md).

Included in that release: Standard-compatible setup, cheaper-time capacity,
read-only plan/status, a deduplicated decision trigger, explicit-input battery
duration estimation and Summary/settings health presentation are implemented.
All 94 previously released Flow contracts are preserved. The earlier 726-test
candidate is now part of the combined 742-test release, not a physical field pass.
Real-Homey notification-only checks require a separately approved test Flow.
See [execution record](handover/charging-summary-health-and-battery.md).

App-wide bug bash: confirmed bug families fixed plus deadline
formatter optimisation; 672 tests, delivered as v1.0.38 / Build 38 Test. The
[review](blueprint/08-bug-bash-report.md) separates fixes from remaining work.
BBA-10 legacy reporting coverage is fixed and regression-tested. Local Pro
upgrade preserves device/settings/Flow fingerprints. Build 39 / v1.0.39 Test and
Build 38 / v1.0.38 Live verified on 7 October; no certification/Live action here.
Reporter confirmation remains unavailable; malformed
IOG handling needs an affected-account retest. S78 Flow guidance is delivered
on Pro and Test as v1.0.39 on 7 October; UI/requester acceptance and broader source-status
work remain open. S77 API contract fixtures remain proposed.

5 October: S81–S83 software delivered for testing, including exact local deadlines,
all-slot selection, bounded duration/fallback, replanning and persisted per-run
lifecycle. Fourteen additive cards; cache-only boundary timers add no provider
requests. Standard/Advanced Flow recipes and implementation evidence are in
[`handover/sprints-81-83-charging-flows.md`](handover/sprints-81-83-charging-flows.md).
Source, local Pro and Test delivery are verified. Real UI/requester/physical
acceptance remains open. No live Flow edits or battery writes.

The user authorised completion of the charging software and the four 9 October
follow-ups (summary, decision events, battery-duration helper and cached health).
This is scoped S78 supportability work, not full S77–S80 closure or broader
product-growth delivery.

S73–S75 were delivered as v1.0.37 and remain included in v1.0.40. Build 38
is Live (channel readback 7 October; not promoted here). S76 monitoring ended early at user request with stable
sampled observations and coverage gaps, not a verified 48-hour pass. Reporter/UI/
IOG-night/unsupported-tariff gates remain open. No automatic Live clearance.

The task-level specification, new backlog `BL-32`–`BL-39`, acceptance criteria,
evidence, dependencies and release gates are in
[`handover/sprints-73-80-spec.md`](handover/sprints-73-80-spec.md).

## Sprint Sequence

| Phase | Sprint | Outcome | Priority / size | Dependency | Status |
|---|---|---|---|---|---|
| Reliability | S73 — Event lifecycle and announcement deduplication | Saving Sessions and Power Ups do not replay historical events or repeat announcements after polling/restart | P1 / M | None | Delivered for testing in v1.0.37 |
| Reliability | S74 — Cache-only widgets and bounded recovery | Opening, refreshing or configuring a widget causes zero outbound API requests; background recovery is bounded | P1 / M–L | None; release after S73 preferred | Delivered for testing in v1.0.37 |
| Reliability | S75 — Dispatch eligibility and graceful degradation | Unsupported accounts are distinguished from unknown/degraded state without false charging/cancellation signals | P2 / M | None; reuse S74 recovery conventions | Delivered for testing in v1.0.37 |
| Release confidence | S76 — Field validation and support closure | A verified release candidate, migration/restart evidence, and an explicit record of remaining field gaps | P1 / M | S73–S75 | Monitoring ended early; field gates pending |
| Maintainability | S77 — Release and maintenance hygiene | SHA-pinned workflow upkeep, runbook validation, translation inventory, and an explicit façade-cleanup decision | P2 / S–M | S76; urgent security fixes may pre-empt | Toolchain/audit and pinned CLI release maintenance delivered in v1.0.40; other tasks open |
| Supportability | S78 — Health, onboarding and trust | Existing settings/widgets explain freshness, eligibility, failure and next steps using cached diagnostics | P2 / M | S74–S76 | Charging guidance, independent freshness and opt-in support snapshot delivered in v1.0.40 Test/Pro; actual UI/requester and broader onboarding pending |
| Product growth | S79 — Paired import/export opportunities | A complete-horizon solar/battery recommendation with eligibility and estimate labels | P2 / L | S76, scoped feasibility review | Proposed |
| Product growth | S80 — Run-now-or-wait advice | Plain-language cost/carbon trade-offs using the existing planners | P3 / M | S76; S78 presentation conventions | Proposed |
| Charging Flows | S81 — Price-band and horizon availability conditions | Configurable price-band checks and explicit-horizon threshold availability, with unknown separate from none | P2 / M | S76; S78 naming conventions | Delivered in v1.0.38 Test; field pending |
| Charging Flows | S82 — Bounded cheapest-slot fallback | Cheapest required duration, preferred price cap and explicitly enabled fallback cap | P2 / M–L | S81; existing target-rate planner | Delivered in v1.0.38 Test; field pending |
| Charging Flows | S83 — Slot lifecycle and practical Flow recipes | Reliable entry/exit for separated selected slots, accessible examples and real-Homey validation | P2 / M | S81–S82 | Delivered in v1.0.38 Test; field pending |

Charging code was prioritised by the user while retaining S76 field gaps.
Next requires field acceptance; S77/S78 maintenance/support
remain ahead of optional S79/S80 growth. Urgent reliability
or security fixes pre-empt feature work. The charging-Flow scope and acceptance
gates are in [`handover/sprints-81-83-charging-flows.md`](handover/sprints-81-83-charging-flows.md).

Sizes are relative complexity, not calendar promises. S73 can ship independently
as an urgent patch; it should not wait for S74, S75 or a real Octopus event. S76
closes the combined reliability phase, not the earlier sprints' individual
validation obligations. Allocate concrete dates only after tooling, test-account
availability and the S73 migration design are checked.

7 October maintenance readback: GitHub lists four open development-scope alerts,
two high for `js-yaml` and two medium for `brace-expansion`. The production audit
reports zero vulnerabilities; that does not close the tooling alerts. Prioritise
their investigation in S77 with separate dependency changes and full CI, rather
than bundling lockfile fixes into this documentation sync.

9 October: those observations are historical. The new toolchain/lockfile candidate
reports zero findings in both audit scopes; GitHub readback confirms zero open
Dependabot and code-scanning alerts after merge. Equivalent official CLI commands
replaced Docker wrappers after repeated upstream pull-rate failures, preserving gates.
Workflow action runtime maintenance and broader S77 tasks remain separate.

## Release Milestones

| Milestone | Scope | Exit evidence |
|---|---|---|
| R1 — Announcement hotfix | S73 | Large-history regression passes; migration/restart do not replay events; new eligible events still fire |
| R2 — Reliable data surfaces | S74–S75 | All widget routes are cache-only; outage recovery has measured request bounds; eligibility and stale dispatch tests pass |
| R3 — Reliability phase closure | S76 | Local/Test smoke evidence, release/build/channel readback, and reporter follow-up evidence or explicitly accepted field gaps |
| R4 — Easier operation | S77–S78, if prioritised | Maintenance checks and accessible cached health presentation pass |
| R5 — Product differentiation | S79–S80, if prioritised | Recommendation feasibility, complete-data gates and estimate wording verified |

Release versions are assigned through the repository's release workflow when
implementation is ready. The authorised reliability delivery is using that workflow;
no manual Live promotion is implied.

## Operational Verification Still Required

| Item | Current evidence | Remaining check |
|---|---|---|
| Build 36 promotion | Live in Homey Developer Tools on 4 October | Closed for Build 36; verify the channel separately for each future build |
| Local Homey Pro installation | v1.0.40 installed/read back; cached app API responds; identities, settings and Flow fingerprints unchanged | Installation closed; affected real-UI/Flow and overnight behaviour remain separate gates |
| Price-band widgets | Positive community screenshot and feedback | Both widgets, custom thresholds, non-default palettes, selection persistence and accessibility on a real Homey |
| Meter selection | Community report did not explicitly confirm resolution | Reproduce with multiple meters and stale selections; never silently substitute another meter |
| Energy Optimiser and representative Flows | Engineering delivery recorded | Real-Homey smoke checks, including equal-price slots and stale-data gates |
| IOG overnight pricing | Later fixes recorded; v1.0.21 day-price confirmation exists | Current-build observation spanning the published day/night boundary |
| EV boost start/cancel | Implemented with opt-in off | Separate explicit opt-in and physical-response verification; not required to exercise writes during reliability testing |

## Continuity with the Earlier Roadmap

S77 carries forward the unimplemented maintenance proposal S67. S78 carries
forward S68 (supportability/onboarding). S79 carries forward S69 (solar/battery).
S80 scopes the advice portion of S70. These are renumbered proposals, not claims
that S67–S70 shipped or additional copies of the same work.

The weekly/monthly digest from S70 remains later backlog: it needs separate
opt-in, deduplication, delivery and settled-versus-forecast acceptance criteria.
Do not silently add it to S80.

## Charging-Flow Feature Requests

Roadmap capture approved on 4 October 2026 following private user feedback. This
public record deliberately contains generic requirements only: no private-message
quotes, sender identity, screenshots or private-thread links. Charging software is
delivered initially in v1.0.38 Test; Build 38 is now Live. Field acceptance and
the current v1.0.40 Test build's UI/physical checks and any Live promotion remain separate.

| ID | Sprint | Requirement | Acceptance focus |
|---|---|---|---|
| BL-40 | S81 | Numeric price bands and “no slots below threshold before deadline” | Explicit meter/horizon, strict threshold semantics, complete fresh coverage; unknown never becomes none |
| BL-41 | S82 | Cheapest separated slots with optional higher-price fallback | Required duration and hard maximum, opt-in fallback, no silent cap relaxation |
| BL-42 | S83 | Selected-slot start/end and understandable Standard/Advanced Flow recipes | Deduplicated slot edges, restart/replan safety, gaps stop charging eligibility; existing IDs preserved |

S78 includes clearer explanations of existing price-threshold, cheapest-hours and
target-rate cards. Reuse the existing widgets and planners; a new widget is not
part of this roadmap. Price-band “green” is a price range, not a carbon claim.

### S78 Follow-up: Flow Inputs and Examples

5–7 October support questions added guidance requirements, not a demonstrated
calculation bug. The authorised charging-guidance slice now includes source hint
updates, a [Standard Flow guide](charging-flows.md) and future/current, boundary
and late-battery regressions. All 678 tests and local build/lint/audit/publish
validation pass. Delivered as v1.0.39 / Build 39 Test and installed on local Pro.
[Execution and remaining checks](handover/s78-charging-guidance.md).
This is not full S78 completion; UI/requester and broader cached-health work remain.

- Explain direct numeric p/kWh limits first, with Number-variable tags optional.
  Colour names are labels, not numeric IDs. Flow inputs do not inherit an arbitrary
  widget instance's settings.
- Show all three strictly increasing upper bounds, inclusive band boundaries,
  and the separate negative band. Include a worked 1p/10p/20p example.
- Distinguish a current-price condition from future-horizon availability and a
  configured plan. A condition is evaluated when its Flow runs, not a new trigger.
- Provide separate configure, period-start, late battery-low and unconditional
  period-stop controls. The original setup action requires Advanced Flow because
  it has output tags. v1.0.40 adds a separate no-output Standard setup card without
  removing those tags; start, late-battery and stop can also be Standard. Actual
  Standard editor/Number-tag/requester acceptance remains a field check.
  Future-slot existence cannot shortcut start logic;
  battery threshold-crossing is not continuous monitoring. Keep native stop limits.
- Document and test unchanged legacy numeric-change triggers on equal-priced
  boundaries; do not use them as a guaranteed half-hourly watchdog or add polling.
- Distinguish inclusive band boundaries from charging slots strictly below a cap;
  missing/stale prices remain unavailable, including inverted conditions.
- Check wording, direct values and compatible Number tags in the real Homey UI,
  then request tester feedback before closing this supportability item. Do not
  change existing argument contracts or install live Flows to validate examples.

No new widget, polling cadence, automatic charging control or promised release
date is implied by this support follow-up. UI, requester, overnight, unsupported-
tariff and physical acceptance gates remain open.

### Charging Capacity and Status Follow-up

Implemented and delivered to Test/Pro in v1.0.40 on 9 October, reusing S81–S83 rather than introducing a
second charging scheduler:

- A no-output Standard configuration action uses the same policy arguments and
  single persisted controller as the existing Advanced action.
- A condition checks whether enough time strictly below a chosen price exists
  before the next local deadline. Partial current slots and separated periods
  count; full fresh coverage is required even for a negative result.
- A decision condition and Advanced diagnostic action explain current preferred
  or fallback eligibility, waiting, insufficient capacity, completed duration
  and expired deadlines. Missing data is explicit and cannot grant inverse permission.

Review/CI and Test delivery are verified. Next: separately approved notification-only real Homey
examples for a duration target, deadline, hard ceiling, early fallback and late
price publication. Do not require a fixed provider publication time. Existing
cached-rate updates already replan the fixed deadline and remaining time budget.
Native battery SOC limits and independent stop controls remain necessary.

Included 9 October extension: the existing Summary widget shows plan
periods, deadline, caps and remaining budget; Summary/settings show safe source-age
and unsupported/degraded guidance. A semantic decision-change trigger is persisted
before emission with legacy silent seeding and no polling. An Advanced helper
converts explicit SOC/usable-capacity/AC-power/efficiency inputs into estimated
duration and requires the actual recent SOC timestamp. At/above target is no need,
not a zero-duration plan; impossible/stale inputs are rejected.

Later, with a concrete integration and separately scoped design: automatic
battery telemetry, continuously adapting SOC budgets, tapering/house loads,
validated charge limits and observed response. Solar/export optimisation remains
S79, not a completed part of this follow-up. Broader cached-health/onboarding and
remaining S77 maintenance stay separate from these delivered presentation improvements.

## Later or Conditional Ideas

| Idea | Start only when |
|---|---|
| Opt-in settled-spend digest | Reliability phase is closed and notification semantics are separately approved |
| Octoplus milestones | Reward semantics are stable and honest wording is possible |
| Multi-account rollup | A privacy-safe aggregation model and separate account freshness are designed |
| Cross-integration cost attribution | A specific Homey recipe and rate-token contract are agreed |
| Additional translations | Community reviewers are available |
| Full device-façade refactor | Characterisation tests and a concrete maintenance benefit justify the risk |

## Non-Negotiable Constraints

- Preserve device identities, capability/Flow/widget IDs and existing user settings.
- No widget-triggered outbound polling, even on empty caches or failures.
- No new Kraken timer; reuse account caches, existing scheduling and measured budgets.
- Failed/partial dispatch reads do not become successful empty plans or cancellation events.
- Missing readings are unknown, not zero; planned charging is not measured charging.
- REST remains authoritative for settlement and billing; forecasts are labelled estimates.
- No silent session enrolment, tariff switching, battery writes or EV control.
- No re-pairing or destructive clean installs as a support workaround.
- No raw diagnostics, credentials or customer/device identifiers in repository artefacts.
