# Octopus Energy for Homey

[Homey](https://homey.app) app that brings your **Octopus Energy** account into Homey — live half-hourly prices, energy usage and cost, standing charge, account balance, and a rich set of Flow cards for automating around dynamic (Agile/Go) pricing.

> Not affiliated with, or endorsed by, Octopus Energy.

## Features

- **Electricity**, **Gas**, and **Export/SEG** meter devices, auto-discovered from one or more accounts.
- Current **unit rate** and **standing charge** for your real tariff (Agile, Go, fixed, variable, Economy 7, …).
- **Price level** (plunge / cheap / normal / expensive) from thresholds you set.
- **Usage** and **cost** over the last 24 hours, plus a cumulative meter shown in **Homey Energy**.
- **Account balance**, Octoplus points, Saving Sessions, Free Electricity (Power Up), and Intelligent dispatches.
- Regional **carbon intensity**, renewable generation percentage, and price/carbon-aware charging plans.
- Agile, price, carbon, export, Energy Optimiser, account summary, and upcoming-price timeline widgets, each showing a **provenance badge** (Current / Stale / Unknown) and clearly labelling app-derived recommendations and forecasts as **estimates**, never settled figures.
- Opt-in **estimated effective rate** for Intelligent Octopus Go on the summary widget — off by default, clearly labelled an estimate (never a bill or settlement), equal to your household unit rate with EV-device rates shown separately (enable it under Settings).
- **Flow cards**
  - Triggers cover prices, thresholds, charge windows, carbon, tariffs, dispatches (including `dispatch_cancelled` and `dispatch_changed`), account balance, and Saving Sessions.
  - Conditions cover cheapest/peak periods, price and carbon levels, renewables, dispatch state, account balance, and the `relative_price_band_is` relative price band.
  - Actions refresh data, plan price/carbon-aware charging, find export peaks, and compare tariffs.
  - **Advanced (opt-in) planner & analytics** with explicit earliest/latest/random tie strategies — `find_cheapest_slot_advanced`, `plan_charge_advanced`, `analyse_price_day` (electricity) and `find_peak_export_slot_advanced`, `plan_export_advanced` (export). Every output is an explicitly-labelled estimate.

## Setup

The unreleased 9 October candidate also adds independent source-age badges beside
Summary values and an opt-in support snapshot in App Settings: create, review/copy,
then download JSON. It is cache-only and never uploads automatically. Review
before sharing: source ages, counts and planning limits can reveal household
behaviour even without identifiers. See the
[execution and acceptance checklist](docs/handover/maintenance-freshness-support.md).

1. Get your **API key**: Octopus account → *Personal details* → *Developer settings*.
2. Find your **account number** (form `A-XXXXXXXX`), shown on your bills.
3. Add an **Electricity** or **Gas** Meter device and enter both when prompted.

Public tariff prices need no auth; consumption and balance use your API key.

## Charging Flows

“There are cheap slots before a deadline” checks future availability. It does
not mean “charge now”. Use configured-plan start/end events and current plan
eligibility for timed charging, with separate battery limits and a stop Flow.
See the [charging Flow guide](docs/charging-flows.md) for the
configure/start/stop recipes, late battery changes, missing prices and the
difference between a price cap and the cheapest remaining slot.

Unreleased source candidate (9 October): Standard-compatible plan setup, cheaper
time capacity and plan status, decision-change events and an explicit-input
battery-duration estimate. The existing Summary widget shows selected periods,
budgets and caps; Summary/settings explain source ages and safe next steps.
These six additive cards and UI changes are not in released v1.0.39 / Build 39.
See the [implementation and pending delivery record](docs/handover/charging-summary-health-and-battery.md).

## Development

```bash
npm ci
npm run build        # tsc
npm test             # tsc + node --test
npm run lint         # eslint
npm audit --omit=dev # production dependency gate
npx homey app validate --level publish
npx homey app install # install on the configured local Homey Pro
```

- TypeScript, Homey SDK v3, Homey Compose (`.homeycompose/`).
- API client in `lib/OctopusClient.ts` (REST) and `lib/KrakenClient.ts` (GraphQL, balance).
- Pure tariff helpers in `lib/rates.ts` (unit-tested in `test/`).
- Shared device/driver bases in `lib/OctopusMeterDevice.ts` and `lib/OctopusMeterDriver.ts`.
- AI/human takeover starts in [`docs/ai-handover.md`](docs/ai-handover.md).
- Repository rules for coding agents are in [`AGENTS.md`](AGENTS.md).
- Current optional work is in [`docs/roadmap-next.md`](docs/roadmap-next.md).
- Durable implementation gotchas are in [`docs/engineering-learnings.md`](docs/engineering-learnings.md).
- Detailed release history remains in [`HANDOVER.md`](HANDOVER.md).

## Current release

Source version `1.0.39`. The [Test channel](https://homey.app/a/uk.co.zarb.octopusenergy/test/)
is Build 39; Build 38 / v1.0.38 is Live (verified 7 October 2026).
Homey App Store builds are uploaded by the publish
workflow; promotion to Test/Live is a manual dashboard step. The committed
multi-model roadmap and its optional BL-25/26/27/31 follow-ons are complete.
Highlights across the recent releases:

- **v1.0.39** — clearer charging Flow hints and Standard Flow guidance for
  future versus current eligibility, late battery-low events and separate stops.
  The existing plan-configuration action requires Advanced Flow; controls can be Standard.
  Existing runtime behaviour and Flow contracts are unchanged; field checks remain open.
- **v1.0.38** — additive charging-plan, price-band and slot-availability cards,
  plus app-wide timeout, missing-data and cost-coverage fixes. Field acceptance
  remains separate from software/Test delivery.
- **v1.0.37** — history-safe session announcements, cache-only widget reads,
  bounded background recovery, and evidence-based dispatch eligibility with
  fail-closed stale plans. S76 monitoring ended early, not as a verified 48-hour
  pass; reporter and other field gates remain open.
- **v1.0.36** — configurable five-band price colours in Agile Prices and Price
  Timeline, with standard, colour-blind-friendly and high-contrast palettes,
  accessible price-band labels, and an Agile classic-mode fallback.
- **v1.0.35** — a pure, fail-closed price/carbon optimiser, interactive Energy
  Optimiser widget, cheap-and-green Flow trigger/condition, and export-peak trigger.
- **v1.0.34** — additive calendar "today so far" usage/cost tiles, full JavaScript
  test/widget lint coverage, and SBOM/provenance documentation.
- **v1.0.33** — internationalisation: runtime i18n (`homey.__()` with
  `locales/en.json` + `nl.json`) plus Dutch app description, device names, and all
  value (capability) titles.
- **v1.0.32** — Intelligent Octopus Go dispatch **control**: a read-only
  "EV boost active" condition, and a consent-gated boost write (start/cancel a bump
  charge) that is **off by default** and fails closed.
- **v1.0.31** — Power Up (Free Electricity) automation parity + reminders, and an
  accessibility pass across widgets and settings.
- **v1.0.30** — honest tariff comparison 2.0 (eligibility + confidence, never a
  single "best") and saving-session "starting soon" de-duplication.

Earlier in this line (Sprints 42–47): a shared Kraken request budget and live-data
poller, a device-aware dispatch truth model, a billing-period summary, live-energy
presentation and provenance badges, an opt-in estimated Intelligent Octopus Go
effective rate (never settlement), and an opt-in advanced planner & tariff-analytics
engine. Every estimated, planned, or relative figure is labelled as such and is
never presented as a settled bill. The quality baseline is a clean lint and
dependency audit, a full passing test suite, and successful Homey publish
validation. See [`HANDOVER.md`](HANDOVER.md) for the full as-built state.

## API reference

Octopus Energy REST + GraphQL: https://docs.octopus.energy/

## Publishing

CI workflows live in `.github/workflows/` (validate, version, publish).

Dispatch **Publish Homey App** from the protected `main` branch. Enter the annotated
release tag (for example `v1.0.45`) and the full reviewed commit SHA. Leave
**Publish** unchecked for a dry run. The job verifies the tag, its commit on
main’s first-parent history, the manifest versions and the changelog. It validates
that exact commit with Node.js 22. The dry run skips the deployment job.

For an actual release, explicitly select **Publish** and approve the deployment
to the `homey-publish` GitHub environment. Restrict that environment to the
`main` branch, require a trusted release reviewer, and disable administrator
bypass. Store the Homey publisher token only as the environment secret
`HOMEY_PUBLISH_TOKEN`. Remove the legacy repository secret `HOMEY_PAT` and
revoke its old token upon rotation. Test, Live and certification are separate
actions in Homey Developer Tools.

The app validates at `publish` level. Homey currently reports two expected
`energy.cumulative` warnings:

- `drivers.electricity` declares only `cumulativeImportedCapability` because an
  import meter should not report exported production.
- `drivers.export` declares only `cumulativeExportedCapability` because an SEG
  export meter should not report imported consumption.

Those warnings are intentionally left visible rather than adding fake zero-value
capabilities; the Homey publish validator still accepts the app.

## Security

Octopus API keys and account numbers are stored only in the Homey device store
and sent to Octopus Energy over authenticated HTTPS requests. Never include real
credentials in issue reports, screenshots, logs, or test fixtures. Report
suspected vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
