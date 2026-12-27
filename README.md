# Octopus Energy for Homey

[Homey](https://homey.app) app that brings your **Octopus Energy** account into Homey — live half-hourly prices, energy usage and cost, standing charge, account balance, and a rich set of Flow cards for automating around dynamic (Agile/Go) pricing.

> Not affiliated with, or endorsed by, Octopus Energy.

## Features

- **Electricity**, **Gas**, and **Export/SEG** meter devices, auto-discovered from one or more accounts.
- Current **unit rate** and **standing charge** for your real tariff (Agile, Go, fixed, variable, Economy 7, …).
- **Price level** (plunge / cheap / normal / expensive) from thresholds you set.
- **Usage** and **cost** over the last 24 hours, plus a cumulative meter shown in **Homey Energy**.
- **Account balance**, Octoplus points, Power Down events, Power Ups, Happy Hours and Intelligent dispatches.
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

On the Gas Meter, **Tracked gas usage** is the running total in m³ that Homey
builds from Octopus consumption data. For a register reading, use the number
on the physical gas meter.

## Charging Flows

“There are cheap slots before a deadline” checks future availability. It does
not mean “charge now”. Use configured-plan start/end events and current plan
eligibility for timed charging, with separate battery limits and a stop Flow.
See the [charging Flow guide](docs/charging-flows.md) for the
configure/start/stop recipes, late battery changes, missing prices and the
difference between a price cap and the cheapest remaining slot.

## Using the new Flow cards and widgets in this source candidate

- Use **A confirmed Octoplus event is active** on the intended meter.
  An invitation can appear before participation is confirmed.
- **Get standard Go cost report** separates the latest verified night from
  the latest full day. Use the readiness tag before reporting overnight use.
  Expand Summary for the half-hour costs and reasons for missing figures.
- **Record appliance energy** estimates the cost of one cycle from cumulative
  kWh readings. **Save appliance programme** puts a one-time recommendation
  in Energy Optimiser. Review the [Flow examples and limits](docs/reviews/home-assistant-sprints-17-21.md).

- On a half-hour tariff, select the same electricity meter and count (1–24)
  in **Electricity Prices** and **Now is one of today’s cheapest half-hours**.
  Earlier slots win ties. The chart colours can represent price bands. The
  numbered list gives the daily selection. Missing or stale coverage stops
  the condition in either direction. Entry and exit triggers observe adjacent
  periods on a successful refresh. Keep independent equipment stop limits.
- On standard Octopus Go, use **Octopus Go off-peak** cards and the chart’s
  actual low-rate periods. An Intelligent Go charging window shows planned
  activity. Only an EV or charger measurement can confirm charging power.
- In **Energy Optimiser**, expand **Run now or wait?**, enter a duration, kWh
  and finish time, then compare estimated grid costs. **Compare running now with
  waiting** returns the recommendation to Advanced Flow. Choose a fixed UTC
  timestamp with milliseconds in Flow if the deadline must expire. HH:MM
  means the next occurrence in Homey time.
- For surplus estimates select both the import and export registers of the
  same physical meter. Supply round-trip efficiency only to model storage.
  The app assumes enough surplus for the load. It issues no control commands.
- Open **Summary** or **Settings → Tariffs** to see cached coverage.
  Source alerts are optional and default to off. Settings also shows recent
  Saving Session and Power Up trigger attempts.

### Protecting a Flow when prices are missing

Add **Prices cover the whole period until** before a price-dependent action.
Use a finish time such as `07:00` in Homey time, or a fixed UTC instant such as
`2027-01-02T07:00:00.000Z`. A confirmed gap makes the condition false.
Unknown, stale or conflicting data stops either direction. **Check price
coverage** returns the state, reason, first gap, deadline and last successful
read. These checks require fresh published single-register import prices.

**Price coverage was lost** and **Price coverage was restored** observe the
next six hours by default. In App Settings choose 1–24 hours and optionally
enable Timeline notifications. The first observation and changes of horizon
set a baseline silently. Existing Flows need the new condition to use this guard.

### Exploring costs and flexibility

- **Summary** shows the latest complete UK day in the current billing window
  at the current tariff. Export credit and net require a matching paired
  register and complete export data for that same day.
- **Timeline** aligns account events and planned charging with 24 half-hour
  price slots. Hatched slots have no usable price. Check source age before
  relying on plans. Completed dispatches describe control windows only.
- **Replay settled UK tariff costs** reads historical prices and import
  usage on request. Try seven days ending two days ago to allow for
  settlement lag. Inspect each day in **Summary → Tariff replay**. Missing
  usage, prices or standing charges exclude a result from ranking.
- **Energy Optimiser → Run now or wait? → Flexible load, solar and storage**
  compares full half-hours. Only opt in to pauses for a load that can resume.
  Compare once to see the required forecast length. Enter comma-separated
  kWh per half-hour for generation and other demand. The separate battery
  estimate uses stored kWh above reserve multiplied by discharge efficiency.
  These inputs stay in the widget. Estimates exclude export opportunity cost,
  battery purchase cost, power limits and battery wear.

See the [worked example, limits and sprint notes](docs/reviews/community-sprints-2026-12.md).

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

The [Homey catalogue](https://apps-api.athom.com/api/v1/app/uk.co.zarb.octopusenergy)
listed v1.0.45 / Build 45 as Live on 24 December 2026, with no separate Test
build. Source changes above are pending review and release. The release
workflow validates a tag and commit before any authorised publication.

- **v1.0.45** — standard Go price periods, faster tariff switching and three
  off-peak Flow cards.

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
