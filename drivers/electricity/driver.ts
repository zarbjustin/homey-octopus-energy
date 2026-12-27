'use strict';

import Homey from 'homey';
import type { ProgrammeInput, planTokens } from '../../lib/planning/appliance';
import type { Sample, cycleTokens } from '../../lib/reporting/applianceCost';
import type { goReport } from '../../lib/reporting/goCosts';
import { OctopusMeterDriver } from '../../lib/OctopusMeterDriver';
import { crossedBelow } from '../../lib/rates';
import type { compareLoad } from '../../lib/planning/loadAdvice';
import { inDailySelection } from '../../lib/pricing/widgetDay';
import { slotSelection } from '../../lib/planning/priceAvailability';
import { CHARGING_PLAN_DECISIONS } from '../../lib/planning/chargingPlan';
import { estimateBatteryDuration } from '../../lib/planning/batteryDuration';

interface ElectricityDevice extends Homey.Device {
  isOctoplusActive(kind: string): boolean;
  getGoCosts(): ReturnType<typeof goReport> | null;
  recordAppliance(sample: Sample): Promise<ReturnType<typeof cycleTokens>>;
  saveProgramme(input: ProgrammeInput): Promise<ReturnType<typeof planTokens>>;
  getProgramme(name: string): ReturnType<typeof planTokens>;
  removeAppliance(name: string, kind: string): Promise<boolean>;
  programmeCanRun(name: string, nowOnly: boolean): boolean;
  runningCostBelow(name: string, pence: number): boolean;
  hasEnoughThresholdTimeBefore(price: number, by: string, duration: number): boolean;
  getChargingPlanStatus(): {
    status: string; selection: string; active: boolean; decision: string;
    explanation: string; estimate_label: string;
  };
  getThresholdSlotsBefore(price: number, by: string): { status: string; slots: Array<{ start: number; end: number; price: number }> };
  configureChargingPlan(mode: string, price: number, by: string, duration: number, fallback: string, maximum: number): Promise<{
    status: string; selection: string; active: boolean; slots: unknown[];
  }>;
  getChargingPlanEligibility(): boolean;
  cancelChargingPlan(): Promise<void>;
  getThresholdSlots(price: number, within: number): { status: string; slots: Array<{ start: number; end: number; price: number }> };
  isInThresholdSlot(price: number, within: number): boolean;
  runTariffReplay(days: number, ending: number): Promise<{ best: string; saving: string; usage: number; prices: number }>;
  getPriceCoverage(by: string): {
    state: string; reason: string; gap: string; through: string; last_success: string;
  };
  isDailyCheapest(count: number): boolean;
  getConfiguredPriceBand(green: number, yellow: number, orange: number): string;
  getBoundedThresholdSlots(price: number, within: number, duration: number, fallback: boolean, maximum: number): {
    status: string; slots: Array<{ start: number; end: number; price: number }>;
  };
  getCurrentPrice(): number | null;
  getPriceLevel(): string | null;
  isCheapestNow(hours?: number): boolean;
  isWithinCheapestPeriod(duration: number, within: number): boolean;
  isInCheapestPlan(duration: number, by: string): boolean;
  isNightRate(): boolean;
  isGoOffPeakActive(): boolean;
  isCheapestPercentile(percent: number, hours: number): boolean;
  getRenewablePercent(): number | null;
  refreshNow(): Promise<void>;
  getBoostTargetChoices(query: string): Promise<{ id: string; name: string }[]>;
  bumpCharge(target?: string): Promise<{ currentState: string }>;
  cancelBoost(target?: string): Promise<{ currentState: string }>;
  findCheapestSlot(within: number, duration: number): { start_time: string; price: number } | null;
  findCheapestHours(duration: number, by: string): { count: number; first_start: string; price: number } | null;
  getCarbon(): number | null;
  getCarbonLevel(): string | null;
  isGreenestNow(hours?: number): boolean;
  compareTariffs(days: number): Promise<{ best_product: string; current_annual: number; best_annual: number; annual_saving: number; confidence: string; note: string } | null>;
  planCharge(neededKwh: number, chargeRateKw: number, by: string): { count: number; first_start: string; price: number; cost: number } | null;
  planGreenCharge(neededKwh: number, chargeRateKw: number, by: string, greenness: number): {
    count: number; first_start: string; end: string; price: number; carbon: number;
    estimated_cost: number; estimated_emissions: number; extra_price: number;
    carbon_reduction: number; confidence: string; estimate_label: string;
  } | null;
  getLoadAdvice(duration: number, energy: number, by: string): ReturnType<typeof compareLoad>;
  getCostCarbonPlan(durationHours: number, withinHours: number, greenness: number): {
    available: boolean; activeNow: boolean; start: string | null; end: string | null;
    averagePrice: number | null; averageCarbon: number | null; confidence: string;
  };
  isInCostCarbonWindow(durationHours: number, withinHours: number, greenness: number): boolean;
  costCarbonWindowStartedNow(durationHours: number, withinHours: number, greenness: number): boolean;
  findExtremeSlotAdvanced(kind: 'import' | 'export', within: number, duration: number, tie: string, seed: string): {
    start_time: string; end_time: string; price: number; window_start: string; window_end: string;
    tie_rule: string; price_basis: string; estimate_label: string;
  } | null;
  planAdvanced(kind: 'import' | 'export', neededKwh: number, rateKw: number, by: string, tie: string, seed: string): {
    count: number; first_start: string; last_end: string; weighted_average_price: number;
    estimated_amount: number; baseline_amount: number; estimated_saving: number;
    window_start: string; window_end: string; tie_rule: string; estimate_label: string;
  } | null;
  analysePriceDay(which: 'today' | 'tomorrow'): Record<string, string | number> | null;
  currentPriceBand(): string | null;
  isDataSourceStale(source: string): boolean;
  isMonthlyCostAbove(amount: number): boolean;
  isInTargetRateWindow(durationHours: number, byTime: string, maxPrice?: number): boolean;
  targetRateStartedNow(durationHours: number, byTime: string, maxPrice?: number): boolean;
  getTargetRatePlan(durationHours: number, byTime: string, maxPrice?: number): {
    start: string; end: string; average_price: number; max_slot_price: number;
    target_met: boolean; cheapest_available: number; slots: number;
  } | null;
  dispatchStartsWithin(minutes: number): boolean;
  getNextDispatch(): {
    start: string; end: string; type: string; confidence: string; minutes_until: number;
  } | null;
}

type Args<T> = T & { device: ElectricityDevice };

module.exports = class ElectricityDriver extends OctopusMeterDriver {

  async onInit(): Promise<void> {
    this.fuel = 'electricity';
    this.registerFlowCards();
    this.log('Electricity driver initialised');
  }

  protected accepts(meter: { fuel: string; isExport: boolean }): boolean {
    return meter.fuel === 'electricity' && !meter.isExport;
  }

  private registerFlowCards(): void {
    const { flow } = this.homey;

    // Filtered triggers.
    for (const kind of ['started', 'ended']) {
      flow.getDeviceTriggerCard(`threshold_slot_${kind}`)
        .registerRunListener(async (args: Args<{ price: number; within: number }>, state: { price: number; previous: number }) => {
          args.device.getThresholdSlots(args.price, args.within); // Errors are never inverted into permission.
          const before = state.previous < args.price;
          const active = state.price < args.price;
          return kind === 'started' ? active && !before : before && !active;
        });
    }
    flow.getDeviceTriggerCard('price_below')
      .registerRunListener(async (args: Args<{ price: number }>, state: { price: number; previous: number | null }) => (
        crossedBelow(state.price, state.previous, args.price)
      ));
    flow.getConditionCard('prices_cover_until')
      .registerRunListener(async (args: Args<{ by: string }>) => {
        const coverage = args.device.getPriceCoverage(args.by);
        if (coverage.state === 'unknown') throw new Error(coverage.reason);
        return coverage.state === 'complete';
      });
    flow.getConditionCard('octoplus_active')
      .registerRunListener(async (args: Args<{ kind: string }>) => args.device.isOctoplusActive(args.kind));
    flow.getActionCard('go_cost_report').registerRunListener(async (args: Args<object>) => {
      const value = args.device.getGoCosts();
      if (!value) throw new Error('Waiting for standard Go tariff history.');
      return value;
    });
    flow.getActionCard('record_appliance')
      .registerRunListener(async (args: Args<Sample>) => args.device.recordAppliance(args));
    flow.getActionCard('save_programme')
      .registerRunListener(async (args: Args<ProgrammeInput>) => args.device.saveProgramme(args));
    flow.getActionCard('get_programme')
      .registerRunListener(async (args: Args<{ name: string }>) => args.device.getProgramme(args.name));
    flow.getActionCard('remove_appliance')
      .registerRunListener(async (args: Args<{ name: string; kind: string }>) => args.device.removeAppliance(args.name, args.kind));
    flow.getConditionCard('programme_available')
      .registerRunListener(async (args: Args<{ name: string }>) => args.device.programmeCanRun(args.name, false));
    flow.getConditionCard('programme_active')
      .registerRunListener(async (args: Args<{ name: string }>) => args.device.programmeCanRun(args.name, true));
    flow.getConditionCard('programme_now_below')
      .registerRunListener(async (args: Args<{ name: string; pence: number }>) => args.device.runningCostBelow(args.name, args.pence));
    flow.getActionCard('replay_tariffs')
      .registerRunListener(async (args: Args<{ days: number; ending: number }>) => args.device.runTariffReplay(args.days, args.ending));
    flow.getActionCard('price_coverage_status')
      .registerRunListener(async (args: Args<{ by: string }>) => args.device.getPriceCoverage(args.by));
    flow.getConditionCard('daily_cheapest_now')
      .registerRunListener(async (args: Args<{ count: number }>) => args.device.isDailyCheapest(args.count));
    for (const id of ['daily_cheapest_entered', 'daily_cheapest_left']) {
      flow.getDeviceTriggerCard(id)
        .registerRunListener(async (args: Args<{ count: number }>, state: { previous: number; rank: number }) => (
          inDailySelection(state.previous, args.count) !== inDailySelection(state.rank, args.count)
          && inDailySelection(state.rank, args.count) === (id === 'daily_cheapest_entered')
        ));
    }
    flow.getDeviceTriggerCard('cheapest_slot_started')
      .registerRunListener(async (args: Args<{ hours: number }>) => args.device.isCheapestNow(args.hours));
    flow.getDeviceTriggerCard('target_rate_window_started')
      .registerRunListener(async (args: Args<{ duration: number; by: string; max_price: number }>) => (
        args.device.targetRateStartedNow(args.duration, args.by, args.max_price)
      ));
    flow.getDeviceTriggerCard('green_charge_window_started')
      .registerRunListener(async (args: Args<{ duration: number; within: number; greenness: number }>) => (
        args.device.costCarbonWindowStartedNow(args.duration, args.within, args.greenness)
      ));
    flow.getDeviceTriggerCard('carbon_below')
      .registerRunListener(async (args: Args<{ threshold: number }>, state: { carbon: number; previous: number | null }) => (
        crossedBelow(state.carbon, state.previous, args.threshold)
      ));

    // Conditions.
    flow.getDeviceTriggerCard('charging_plan_run_started').registerRunListener(async () => true);
    flow.getDeviceTriggerCard('charging_plan_run_ended').registerRunListener(async () => true);
    flow.getDeviceTriggerCard('charging_plan_decision_changed').registerRunListener(async () => true);
    flow.getDeviceTriggerCard('go_off_peak_started').registerRunListener(async () => true);
    flow.getDeviceTriggerCard('go_off_peak_ended').registerRunListener(async () => true);
    flow.getConditionCard('go_off_peak_active')
      .registerRunListener(async (args: Args<unknown>) => args.device.isGoOffPeakActive());
    flow.getConditionCard('threshold_slots_before')
      .registerRunListener(async (args: Args<{ price: number; by: string }>) => args.device.getThresholdSlotsBefore(args.price, args.by).status === 'some');
    flow.getConditionCard('charging_plan_active')
      .registerRunListener(async (args: Args<unknown>) => args.device.getChargingPlanEligibility());
    flow.getConditionCard('enough_threshold_time_before')
      .registerRunListener(async (args: Args<{ price: number; by: string; duration: number }>) => (
        args.device.hasEnoughThresholdTimeBefore(args.price, args.by, args.duration)
      ));
    flow.getConditionCard('charging_plan_decision_is')
      .registerRunListener(async (args: Args<{ decision: string }>) => {
        if (!CHARGING_PLAN_DECISIONS.includes(args.decision)) throw new Error('Choose a valid charging plan decision.');
        const result = args.device.getChargingPlanStatus();
        if (['waiting_for_prices', 'not_configured'].includes(result.decision)) {
          throw new Error('Charging plan data is unavailable, stale, incomplete or not configured.');
        }
        return result.decision === args.decision;
      });
    flow.getActionCard('configure_charging_plan_standard')
      .registerRunListener(async (args: Args<{ mode: string; price: number; by: string; duration: number; fallback: string; maximum: number }>) => {
        await args.device.configureChargingPlan(args.mode, args.price, args.by, args.duration, args.fallback, args.maximum);
      });
    flow.getActionCard('get_charging_plan_status')
      .registerRunListener(async (args: Args<unknown>) => args.device.getChargingPlanStatus());
    flow.getActionCard('estimate_battery_duration')
      .registerRunListener(async (args: Args<{
        currentSoc: number; targetSoc: number; capacity: number; power: number;
        efficiency: number; readAt: string; maxAgeMinutes: number;
      }>) => estimateBatteryDuration(args));
    flow.getActionCard('configure_charging_plan')
      .registerRunListener(async (args: Args<{ mode: string; price: number; by: string; duration: number; fallback: string; maximum: number }>) => {
        const state = await args.device.configureChargingPlan(args.mode, args.price, args.by, args.duration, args.fallback, args.maximum);
        return {
          status: state.status,
          selection: state.selection,
          active: state.active,
          slots: JSON.stringify(state.slots),
          estimate_label: 'Planned eligibility, not measured charging; battery safeguards remain required',
        };
      });
    flow.getActionCard('cancel_charging_plan')
      .registerRunListener(async (args: Args<unknown>) => {
        await args.device.cancelChargingPlan();
      });
    flow.getActionCard('get_threshold_slots_before')
      .registerRunListener(async (args: Args<{ price: number; by: string }>) => {
        const state = args.device.getThresholdSlotsBefore(args.price, args.by);
        return {
          count: state.slots.length,
          slots: JSON.stringify(state.slots.map((slot) => ({
            ...slot, start: new Date(slot.start).toISOString(), end: new Date(slot.end).toISOString(),
          }))),
        };
      });
    flow.getConditionCard('threshold_slots_available')
      .registerRunListener(async (args: Args<{ price: number; within: number }>) => (
        args.device.getThresholdSlots(args.price, args.within).status === 'some'
      ));
    flow.getConditionCard('in_threshold_slot')
      .registerRunListener(async (args: Args<{ price: number; within: number }>) => args.device.isInThresholdSlot(args.price, args.within));
    flow.getConditionCard('configured_price_band')
      .registerRunListener(async (args: Args<{ band: string; green: number; yellow: number; orange: number }>) => {
        if (!['negative', 'green', 'yellow', 'orange', 'red'].includes(args.band)) throw new Error('Choose a valid price band.');
        return args.device.getConfiguredPriceBand(args.green, args.yellow, args.orange) === args.band;
      });
    flow.getActionCard('get_threshold_slots')
      .registerRunListener(async (args: Args<{ price: number; within: number }>) => {
        const result = args.device.getThresholdSlots(args.price, args.within);
        return {
          count: result.slots.length,
          hours: result.slots.reduce((sum, slot) => sum + (slot.end - slot.start) / 3600000, 0),
          slots: JSON.stringify(result.slots.map((slot) => ({
            start: new Date(slot.start).toISOString(), end: new Date(slot.end).toISOString(), price: slot.price,
          }))),
          estimate_label: 'Published unit prices; estimated opportunity, not settlement or measured charging',
        };
      });
    flow.getActionCard('get_bounded_threshold_slots')
      .registerRunListener(async (args: Args<{ price: number; within: number; duration: number; fallback: string; maximum: number }>) => {
        if (!['off', 'on'].includes(args.fallback)) throw new Error('Choose fallback on or off.');
        const result = args.device.getBoundedThresholdSlots(args.price, args.within, args.duration, args.fallback === 'on', args.maximum);
        return {
          complete: result.status === 'complete',
          status: result.status,
          selection: slotSelection(result.slots, result.status),
          slots: JSON.stringify(result.slots.map((slot) => ({
            ...slot, start: new Date(slot.start).toISOString(), end: new Date(slot.end).toISOString(),
          }))),
          estimate_label: 'Estimated opportunity; no battery command performed',
        };
      });
    flow.getConditionCard('price_below_now')
      .registerRunListener(async (args: Args<{ price: number }>) => {
        const p = args.device.getCurrentPrice();
        return p !== null && p < args.price;
      });
    flow.getConditionCard('is_cheapest_now')
      .registerRunListener(async (args: Args<{ hours: number }>) => args.device.isCheapestNow(args.hours));
    flow.getConditionCard('price_level_is')
      .registerRunListener(async (args: Args<{ level: string }>) => args.device.getPriceLevel() === args.level);
    flow.getConditionCard('within_cheapest_period')
      .registerRunListener(async (args: Args<{ duration: number; within: number }>) => args.device.isWithinCheapestPeriod(args.duration, args.within));
    flow.getConditionCard('in_cheapest_plan')
      .registerRunListener(async (args: Args<{ duration: number; by: string }>) => args.device.isInCheapestPlan(args.duration, args.by));
    flow.getConditionCard('price_percentile_below')
      .registerRunListener(async (args: Args<{ percent: number; hours: number }>) => args.device.isCheapestPercentile(args.percent, args.hours));
    flow.getConditionCard('is_night_rate')
      .registerRunListener(async (args: Args<unknown>) => args.device.isNightRate());
    flow.getConditionCard('data_source_stale')
      .registerRunListener(async (args: Args<{ source: string }>) => args.device.isDataSourceStale(args.source));
    flow.getConditionCard('monthly_cost_above')
      .registerRunListener(async (args: Args<{ amount: number }>) => args.device.isMonthlyCostAbove(args.amount));
    flow.getConditionCard('in_target_rate_window')
      .registerRunListener(async (args: Args<{ duration: number; by: string; max_price: number }>) => (
        args.device.isInTargetRateWindow(args.duration, args.by, args.max_price)
      ));
    flow.getConditionCard('in_green_charge_window')
      .registerRunListener(async (args: Args<{ duration: number; within: number; greenness: number }>) => (
        args.device.isInCostCarbonWindow(args.duration, args.within, args.greenness)
      ));
    flow.getConditionCard('dispatch_starts_within')
      .registerRunListener(async (args: Args<{ minutes: number }>) => args.device.dispatchStartsWithin(args.minutes));
    flow.getConditionCard('renewables_above')
      .registerRunListener(async (args: Args<{ percent: number }>) => {
        const r = args.device.getRenewablePercent();
        return r !== null && r > args.percent;
      });
    flow.getConditionCard('carbon_below')
      .registerRunListener(async (args: Args<{ intensity: number }>) => {
        const c = args.device.getCarbon();
        return c !== null && c < args.intensity;
      });
    flow.getConditionCard('is_greenest_now')
      .registerRunListener(async (args: Args<{ hours: number }>) => args.device.isGreenestNow(args.hours));
    flow.getConditionCard('carbon_level_is')
      .registerRunListener(async (args: Args<{ level: string }>) => args.device.getCarbonLevel() === args.level);
    flow.getConditionCard('good_now')
      .registerRunListener(async (args: Args<{ max_price: number; max_carbon: number }>) => {
        const price = args.device.getCurrentPrice();
        const carbon = args.device.getCarbon();
        return price !== null && carbon !== null
          && price < args.max_price && carbon < args.max_carbon;
      });

    // Actions.
    flow.getActionCard('refresh_now')
      .registerRunListener(async (args: Args<unknown>) => {
        await args.device.refreshNow();
      });
    flow.getActionCard('bump_charge')
      .registerRunListener(async (args: Args<unknown>) => {
        await args.device.bumpCharge();
      });
    flow.getActionCard('cancel_boost')
      .registerRunListener(async (args: Args<unknown>) => {
        await args.device.cancelBoost();
      });
    for (const [cardId, method] of [['bump_charge_target', 'bumpCharge'], ['cancel_boost_target', 'cancelBoost']] as const) {
      const card = flow.getActionCard(cardId);
      card.registerArgumentAutocompleteListener('target', async (query, args) => (
        args.device ? args.device.getBoostTargetChoices(query) : []
      ));
      card.registerRunListener(async (args: Args<{ target?: { id?: string } }>) => {
        const id = args.target?.id;
        if (typeof id !== 'string' || !id) throw new Error(this.homey.__('error.boost_target_unavailable'));
        await args.device[method](id);
      });
    }
    flow.getActionCard('compare_run_now')
      .registerRunListener(async (args: Args<{ duration: number; energy: number; by: string }>) => {
        const plan = args.device.getLoadAdvice(args.duration, args.energy, args.by);
        return {
          wait: plan.wait,
          start: plan.best.start,
          end: plan.best.end,
          now_pence: plan.immediate.cost,
          best_pence: plan.best.cost,
          saving_pence: plan.saving,
          carbon_difference: plan.carbonDifference === null ? 'Unavailable' : String(plan.carbonDifference),
        };
      });
    flow.getActionCard('find_cheapest_slot')
      .registerRunListener(async (args: Args<{ within: number; duration: number }>) => {
        const result = args.device.findCheapestSlot(args.within, args.duration);
        if (!result) throw new Error('No upcoming rates are available yet.');
        return result;
      });
    flow.getActionCard('find_cheapest_hours')
      .registerRunListener(async (args: Args<{ duration: number; by: string }>) => {
        const result = args.device.findCheapestHours(args.duration, args.by);
        if (!result) throw new Error('No upcoming rates are available yet.');
        return result;
      });
    flow.getActionCard('get_target_rate_plan')
      .registerRunListener(async (args: Args<{ duration: number; by: string; max_price: number }>) => {
        const result = args.device.getTargetRatePlan(args.duration, args.by, args.max_price);
        if (!result) throw new Error('No upcoming rates are available yet.');
        return result;
      });
    flow.getActionCard('get_next_dispatch')
      .registerRunListener(async (args: Args<unknown>) => {
        const result = args.device.getNextDispatch();
        if (!result) throw new Error('No fresh planned dispatch is available.');
        return result;
      });
    flow.getActionCard('find_best_tariff')
      .registerRunListener(async (args: Args<{ days: number }>) => {
        const result = await args.device.compareTariffs(args.days);
        if (!result) throw new Error('Not enough consumption data to compare tariffs yet.');
        return result;
      });
    flow.getActionCard('plan_charge')
      .registerRunListener(async (args: Args<{ needed_kwh: number; charge_rate: number; by: string }>) => {
        const result = args.device.planCharge(args.needed_kwh, args.charge_rate, args.by);
        if (!result) throw new Error('No upcoming rates are available yet.');
        return result;
      });
    flow.getActionCard('plan_green_charge')
      .registerRunListener(async (args: Args<{ needed_kwh: number; charge_rate: number; by: string; greenness: number }>) => {
        const result = args.device.planGreenCharge(args.needed_kwh, args.charge_rate, args.by, args.greenness);
        if (!result) throw new Error('No upcoming rates are available yet.');
        return result;
      });

    // Sprint 47 — opt-in planner & tariff analytics (all estimates, never settled).
    flow.getActionCard('find_cheapest_slot_advanced')
      .registerRunListener(async (args: Args<{ duration: number; within: number; tie_strategy: string; random_seed: string }>) => {
        const r = args.device.findExtremeSlotAdvanced('import', args.within, args.duration, args.tie_strategy, args.random_seed);
        if (!r) throw new Error('No upcoming rates are available yet.');
        return r;
      });
    flow.getActionCard('plan_charge_advanced')
      .registerRunListener(async (args: Args<{ needed_kwh: number; charge_rate: number; by: string; tie_strategy: string; random_seed: string }>) => {
        const r = args.device.planAdvanced('import', args.needed_kwh, args.charge_rate, args.by, args.tie_strategy, args.random_seed);
        if (!r) throw new Error('No upcoming rates are available yet.');
        return {
          count: r.count,
          first_start: r.first_start,
          last_end: r.last_end,
          weighted_average_price: r.weighted_average_price,
          estimated_cost: r.estimated_amount,
          baseline_cost: r.baseline_amount,
          estimated_saving: r.estimated_saving,
          window_start: r.window_start,
          window_end: r.window_end,
          tie_rule: r.tie_rule,
          estimate_label: r.estimate_label,
        };
      });
    flow.getActionCard('analyse_price_day')
      .registerRunListener(async (args: Args<{ day: string }>) => {
        const r = args.device.analysePriceDay(args.day === 'tomorrow' ? 'tomorrow' : 'today');
        if (!r) throw new Error('Prices for that day are not fully published yet.');
        return r;
      });
    flow.getConditionCard('relative_price_band_is')
      .registerRunListener(async (args: Args<{ band: string }>) => args.device.currentPriceBand() === args.band);
  }

};
