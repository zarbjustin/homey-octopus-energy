# Home Assistant ideas for Octopus Energy on Homey

## Local candidate

Sprints 17–21 build on the local v1.0.47 tag, `e9703e7`. The version and
lockfile are unchanged. These changes belong in a later release. This work
does not install Home Assistant, connect another service or create a polling job.

| Sprint | What to try | What the result means |
| --- | --- | --- |
| 17 | Open the Price Timeline and Summary. Select a meter in **A confirmed Octoplus event is active**. | The event, the account's participation and the eventual reward are three separate facts. |
| 18 | Open **Summary** or use **Get standard Go cost report**. | The latest complete night and full UK day have separate dates. |
| 19 | Expand **Half-hour costs** and the tariff replay in Summary. | A complete day includes one standing charge. Go and Agile use the same consumption records. |
| 20 | Use **Record appliance energy** at the start and end of a cycle. | The cycle estimates grid-rate spend from a cumulative kWh counter. It never increases household totals. |
| 21 | **Save appliance programme** and open Energy Optimiser. | The widget and Flow use the same decision for a single run. No equipment commands are sent. |

## 17 · Octoplus participation

Power Down uses the Saving Session cards. Power Up retains the existing
`free_electricity_*` IDs. Happy Hour has four dedicated triggers for an offer,
a booking starting soon, its start and its end. Announcements can be offers only.
Check the meter's confirmed event condition before relying on participation.
An app-wide trigger can relate to a different account. The old Power Up condition
requires exactly one account. The selected-meter condition checks that meter's
account. Unknown participation, a failed read or an expired snapshot stops the
condition even when inverted.

Only the latest valid snapshot supplies eligibility. Removing a Power Up
withdraws it even if a prior booking still exists. A booked Happy Hour can
appear solely in the account's bookings. An event first seen while active
seeds silently. A ledger from an earlier app version retains deduplication
without inheriting assumed participation. The existing Power Up notification
preference also covers booked Happy Hours.

The Summary separates account balance, Octopoints and Happy Hour tokens.
Recent joined events show up to ten provider records from the past 30 days.
An unknown award stays unknown. The balance trend holds up to 14 daily
observations in memory and starts again after restart. Use Octopus for
bookings, eligibility terms and confirmation of credit.

## 18 · Morning Go report

For a future 07:30 Advanced Flow, keep the existing published-rate check.
Add **Get standard Go cost report** on the import meter. Branch on `ready`.

- When true, show `night_date`, `night_usage` and `night_cost`.
- Otherwise show `due` and `status`. Display any earlier figures with their
  own date. A missing night must never read as zero.
- For a complete day, show `day_date`, `low_usage`, `low_cost`, `day_usage`,
  `day_cost` and `night_share`. The share is by kWh. `basis` gives the VAT choice.

The UK Go period is 00:30–05:30 local time. Its elapsed duration can be
four, five or six hours. Pricing requires the paired import agreement and
matching published intervals. Intelligent Go dispatches cannot qualify.
The report uses the current billing period, normally refreshed every two
hours. Data older than three hours is marked stale. If the next reading is
late the report can still show the latest verified night in the period.
No live Flow has been edited.

Example using synthetic rates and three 1 kWh readings

| Time | Unit price | Go band | Cost |
| --- | --- | --- | --- |
| 01:00 | 8p | Night | 8p |
| 12:00 | 30p | Day | 30p |
| 17:00 | 30p | Day | 30p |

The total energy cost is 68p. A 50p standing charge brings the daily estimate
to £1.18. The two existing Insights series retain their original calculation
and IDs. Their labels now identify 16:00–19:00 and the remaining hours.

## 19 · Checking the estimate

The detailed table gives UK time with GMT or BST, kWh, price and cost for
each interval. Look for a missing, invalid or duplicate reading or an
ambiguous rate when a day cannot be priced. Yesterday can be incomplete
while the last complete day is older. The existing on-demand tariff replay
compares Account, Go and Agile day by day. Incomplete comparisons have no
winner. A tariff comparison makes no claim about eligibility to switch.

Summary also gives the Home Mini sample time and a separate consumption-weighted
carbon estimate when the cached forecast covers every reading. Forecast
history is held in memory for up to seven days and reset on a region change.
These figures do not verify a Mini's physical reading, billing or freshness.

## 20 · Tracking a dishwasher cycle

Use the same name on one import meter. Supply **Start new cycle** with the initial
cumulative kWh reading, **Update** at price boundaries when possible, then
**Finish** with the final reading. Give a time with an explicit UTC offset
or use `now` for a reading sampled at execution. Send readings in order,
within 24 hours of sampling, with no more than 24 hours between samples.

If a saved programme has the same name and the cycle starts inside its
selected window, Summary keeps the estimate at the start and shows the
difference from the completed cycle's grid-rate estimate.

Energy between readings is spread uniformly over elapsed time across
verified rates. The app rejects resets, duplicates, tariff or VAT changes
and gaps instead of changing the saved counter. Use **Start new cycle** to replace
a cycle deliberately. Solar, battery and actual appliance power profiles
can change the true cost.

## 21 · Planning one run

Save a name, duration in half-hour steps (0.5–12 hours), kWh, finish time
and maximum p/kWh. A local `HH:MM` resolves once in Homey time. For a fixed
instant use UTC with milliseconds, for example `2027-01-02T07:00:00.000Z`.
The deadline must be within 25 hours. Every price in the contiguous window
must meet the cap. The earliest start wins a tie. A joined Power Down
excludes overlapping windows. Incomplete prices or unknown event data
withhold advice.

**Get appliance programme** returns the cheapest and first qualifying
start, deadline, estimated cost, countdown, availability and reason.
Filter the change, cheaper and window-start triggers by programme name.
The running-now cost condition compares cost only. Check the selected
window separately. Notifications depend on successful refreshes and can
arrive after a boundary. Re-save to arm a new run. Up to eight programmes
and eight latest cycles are stored per meter. **Remove saved appliance
entry** deletes one plan or cycle.

## Design references

The earlier review informed these native Homey adaptations.

- [BottlecapDave](https://github.com/BottlecapDave/HomeAssistant-OctopusEnergy) and [Octopus Energy Dashboard Cards](https://github.com/peterbuch4/octopus-energy-dashboard-cards) informed participation, rewards and balance history.
- [Octoha](https://github.com/samcarrington/octoha) and [Darryl Cauldwell's integration](https://github.com/darrylcauldwell/ha-octopus-energy) informed tariff bands, half-hour detail and measurement times.
- [Tariff Comparison](https://github.com/urbanframe/octopus_energy_tariff_comparison) informed matched daily estimates.
- [Energy Meter Tracker](https://github.com/RGx01/EMT), [SmartStart](https://github.com/alexw23/smartstart) and [Cheapest Period Card](https://github.com/hingston/octopus-cheapest-period-card) informed cycle costs, constraints and timing.

## Acceptance still required

Check live provider field availability, account eligibility, real Go readings
and standing charges after a tariff switch. Check native Homey widget sizing,
token selection and notification timing on a separately authorised Test
installation. Start with notification-only Flows. Existing preservation,
REST recovery and reporter Mini evidence remain separate investigations.
