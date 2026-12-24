# Octopus Energy for Homey · December 2026 review

Reviewed on 24 December 2026. Sprints 6–11 merged in
[PR #77](https://github.com/zarbjustin/homey-octopus-energy/pull/77) as
`b66f4bc`. The local Sprints 12–16 branch starts there.
The [public catalogue](https://apps-api.athom.com/api/v1/app/uk.co.zarb.octopusenergy)
reported Live v1.0.45, Build 45 and no separate Test build. The candidate keeps
the version in source. Its new features have no release or device evidence yet.

## Sprints 6–11

| Sprint | What users can do | Important limits |
| --- | --- | --- |
| 6 · Saving Sessions and Power Ups | See the last six outcomes per account in Settings, including suppressed events and attempted triggers. Repeated quiet polls share a row. | Replacing credentials discards delayed successes and failures before either feed can update the ledger. A recorded attempt cannot confirm receipt by a Flow. |
| 7 · Devices and widgets | Select meters on all seven widgets. Identify tracked gas volume and an active Octopus charging window. | The gas total accumulates in m³. Usage and cost use kWh. A schedule and net household power cannot prove EV charging. |
| 8 · Cheapest half-hours | Use the Electricity Prices selection in Flow. Set the same count on the same meter. Enter and leave triggers group consecutive selections. | Requires a fresh, complete local day of half-hour prices. The earliest instant wins a tie. For standard Go use its off-peak cards. |
| 9 · Tariff and health | Read the tariff, source, next price and contiguous coverage in Summary or Settings. Enable stale and recovery alerts if wanted. | Uses cached rates. Alerts start silently and follow observed changes for prices, usage, balance and carbon. The separate Home Mini investigation needs fresh reporter evidence. |
| 10 · Run now or wait | Compare one constant load in Energy Optimiser or Advanced Flow. See cost in pence and optional forecast carbon change in grams. | Grid price estimates exclude standing charges. Later starts align to half hours. A missing price before the deadline blocks advice. |
| 11 · Solar surplus | Select import and export in Energy Optimiser. Compare using surplus now, selling now and buying later, or storing it with a supplied efficiency. | Requires matching account, physical serial and VAT basis, distinct import and export points, and sufficient rates. Separate physical meters remain unsupported. No control commands. |

### Reading a comparison

For a 2 kWh load over 30 minutes, 30 p/kWh now costs 60p. At 8 p/kWh
later it costs 16p, saving 44p on grid purchases. If enough solar energy
is available now, using it directly costs 0p at the grid. Selling those
2 kWh at 15 p/kWh earns 30p. Buying the load later for 16p then gives
a 14p net credit. At 80% round-trip efficiency storage delivers 1.6 kWh.
Buying the remaining 0.4 kWh costs 3.2p. These alternatives are mutually
exclusive. Battery wear, standing charges, export caps and actual solar
availability are outside the estimate.

## Evidence behind the next priorities

- The [public app topic](https://community.homey.app/t/156860/38) still ends
  at reply 38. The [gas question](https://community.homey.app/t/156860/37)
  needs comparable displays and units. The [charging indicator](https://community.homey.app/t/156860/26)
  and [meter choice](https://community.homey.app/t/156860/27) reports warrant
  checks in the real editor. Retain the existing palettes and saved settings.
- The public Homey Energy discussion covers [UK tariff and export accounting](https://community.homey.app/t/homey-energy-megathread/123457/886),
  [missing prices interrupting Flows](https://community.homey.app/t/homey-energy-megathread/123457/904),
  [hiding irrelevant gas information](https://community.homey.app/t/homey-energy-megathread/123457/909)
  and [UK dynamic pricing](https://community.homey.app/t/homey-energy-megathread/123457/910).
  These are platform requests. They do not establish that Octopus feeds failed or
  that an app can supply native prices to the Energy tab.
- [Home Assistant Octopus Energy](https://github.com/BottlecapDave/HomeAssistant-OctopusEnergy)
  describes [empty-rate repairs](https://bottlecapdave.github.io/HomeAssistant-OctopusEnergy/repairs/tariff_rates_empty/),
  [event calendars](https://bottlecapdave.github.io/HomeAssistant-OctopusEnergy/architecture_decision_records/0003_move_to_calendar_entities_for_octoplus_events/)
  and [timeframe planning](https://bottlecapdave.github.io/HomeAssistant-OctopusEnergy/migrations/target_timeframes/).
  Homey already has planners and lifecycle Flows. The useful additions are clearer
  reasons for missing data and a single view of events.
- The [Octopus Energy Rates Card](https://github.com/lozzd/octopus-energy-rates-card)
  makes half-hour comparisons easy to scan. [Predbat](https://github.com/springfall2008/batpred/blob/main/docs/what-does-predbat-do.md)
  combines forecasts with costs. Both inform the proposals below. No upstream
  code, new service dependency or device control is included.

## Sprints 12–16 · Implemented and tested offline

| Priority | Sprint | Scope | Acceptance test |
| --- | --- | --- | --- |
| 1 | 12 · Protect Flows during price gaps | Add a cached condition for complete prices through a chosen finish time. Expose the first uncovered interval, last success and recovery reason. Add an optional coverage lost/restored pair alongside existing stale-source alerts. | Replay missing tomorrow, an internal gap, a rate correction, 403 and 429. Both condition directions stop on unknown data. No extra fetches, substitute market rates or repeated alerts. |
| 2 | 13 · UK Energy dashboard | Check the current Homey SDK for a supported native tariff interface. Independently add a compact view of import cost, export credit, standing charges and net position. Hide unpaired fuels. | Compare a settled UK day against its half-hour records, including negative prices and a clock change. Never double-count grid meters. Keep estimates in the app if the native interface cannot express the tariff. |
| 3 | 14 · Event calendar | Overlay Saving Sessions, Power Ups and planned charging windows on the tariff timeline. Show join status, source age and the difference between planned and completed windows. | Handle changed and cancelled events, overlapping offers, two accounts, restart and expired events. No automatic enrolment or duplicate Flow attempts. |
| 4 | 15 · Tariff replay | Extend the existing annual comparison with an inspectable daily breakdown for Go, Agile, Tracker and eligible multi-rate tariffs such as Cosy. Include a price and consumption coverage percentage. | Compare identical settled usage, region, VAT and dates. Test day/night registers, standing charges and tariff switches. Exclude offers with incomplete history from the winner list. |
| 5 | 16 · Solar and flexible loads | Compare a continuous load with an explicitly interruptible load. Offer opt-in solar and demand forecasts, reserve and battery loss assumptions. | Replay cloudy and sunny cases against the same baseline. Report uncertainty. Missing inputs disable the relevant scenario. No battery, inverter or charger commands. |

## Implementation and boundaries

- **12** uses cached published prices only. Gaps stop the positive check.
  Either direction rejects unknown data. Source failure can trigger loss,
  but recovery requires a successful refresh covering the full horizon.
  Alerts follow existing price refreshes. They have no separate clock or poll.
- **13** uses the existing billing read, UK midnights, signed prices and
  one daily standing charge. The [Homey Energy guidance](https://apps.developer.homey.app/the-basics/devices/energy)
  and [Device.setEnergy](https://apps-sdk-v3.developer.homey.app/Device.html#setEnergy)
  describe device energy metadata. We found no documented dynamic tariff
  ingestion interface for this use. Estimates stay in Summary. The app
  retains direction-specific grid meters. A complete day may be unavailable
  just after a billing boundary. Export requires the same account, serial,
  point and tariff as the paired export register. Identifiers stay internal.
- **14** displays a separate snapshot of each latest successful offer feed.
  Withdrawn offers disappear after a successful read. Failed reads retain
  the previous events marked stale. Restart waits for new observations.
  The persisted ledger continues to suppress duplicate attempts. The chart
  spans the current settlement slot and the next 23, preserving gaps and
  simultaneous events. Power Ups have no separate enrolment control.
- **15** adds a separate, explicit Advanced Flow action beside annual
  comparison. A replay covers 1–31 complete UK days ending 1–7 days ago and
  can start once per meter per 15 minutes. Reads use one period per tariff
  with sequential requests, at most four account tariffs and one current
  regional product each for standard Go, Agile, Tracker and Cosy. Access
  denial or throttling stops the chain. Verify offers and eligibility with
  Octopus. Figures assume Direct Debit and the meter VAT setting. They
  exclude rewards, bespoke discounts, dispatch credits and export. One
  verified account agreement must cover each whole day. A mid-day switch
  prevents ranking. Missing standing charges can exclude a result even
  with 100% unit prices. The widget reads the last in-memory result only.
- **16** uses the same kWh and full future slots for both schedules. At
  10, 30, 5 and 20 p/kWh a two-slot 2 kWh load costs 25p continuously or
  15p split. Solar and battery scenarios reprice the chosen schedule
  independently. Both are user assumptions. Missing data disables only
  the affected estimate. No forecast service, enrolment or control was added.

## Offline evidence

Node 22.23.4 with the committed lockfile passed 932 tests, TypeScript and
Homey build, lint, offline production audit and publish-level validation.
The two known cumulative capability warnings remain. Synthetic narrow
browser previews covered Summary, Timeline and Energy Optimiser. These
checks establish local behaviour only. Public product codes, settlement
timing, physical devices and actual notifications need separate verification.

## Verification before a release

1. Review the diff and run CI against the candidate commit. A tag dry run on
   v1.0.45 exercises the earlier release.
2. Before any separately authorised installation, preserve private counter,
   identity, settings and Flow fingerprints. Compare with that same baseline
   afterwards. Stop on throttling.
3. In both dashboard editors check two meters, a saved legacy widget, a removed
   selection and an import/export pair in both orders. Verify the actual IDs
   returned by [Homey's device picker](https://apps.developer.homey.app/the-basics/widgets/settings#devices).
4. Compare the chart with notification-only Flow observations at boundaries.
   Verify standard Go and Intelligent Go independently. Keep native stop limits.
   Collect real receipt times before claiming delivery.
5. Keep the reporter’s Mini sample timestamps and candidate counts separate
   from local REST availability and meter continuity. Do not repeat the earlier
   support reply.
