'use strict';

function bounded(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

module.exports = {

  async getData({ homey, query }) {
    const driver = homey.drivers.getDriver('electricity');
    const devices = driver.getDevices();
    let wanted = query && query.id;
    let exportId = query && query.export_id;
    if (wanted && exportId) {
      const inputs = devices.filter((d) => [wanted, exportId].includes(d.getData().id));
      if (inputs.length !== 1 || wanted === exportId) return { error: 'Select one import and one export meter.' };
      if (inputs[0].getData().id === exportId) [wanted, exportId] = [exportId, wanted];
    }
    if (!wanted && devices.length > 1) return { error: 'Choose a meter in widget settings.' };
    const device = wanted
      ? devices.find((candidate) => candidate.getData().id === wanted)
      : devices[0];
    if (wanted && !device) return { error: 'The selected electricity meter is no longer available.' };
    if (!device) return { error: 'No electricity meter added yet.' };
    if (typeof device.getCostCarbonPlan !== 'function') {
      return { error: 'The optimiser is not available for this meter yet.' };
    }

    if (query && query.compare === '1') {
      let load;
      try {
        load = device.getLoadAdvice(Number(query.duration), Number(query.energy), query.by);
      } catch (err) {
        return { error: err.message };
      }
      const result = { name: device.getName(), load };
      if (exportId) {
        if (!wanted) return { ...result, surplusError: 'Select both meters explicitly in widget settings.' };
        try {
          const meter = homey.drivers.getDriver('export').getDevices()
            .find((d) => d.getData().id === exportId);
          if (!meter) return { ...result, surplusError: 'Choose an available export meter.' };
          result.surplus = device.getSurplusAdvice(load, meter,
            query.efficiency ? Number(query.efficiency) : undefined);
          result.exportName = meter.getName();
        } catch (err) {
          result.surplusError = err.message;
        }
      }
      return result;
    }
    const duration = bounded(query && query.duration, 2, 0.5, 12);
    const within = bounded(query && query.within, 12, 1, 48);
    const greenness = bounded(query && query.greenness, 0.5, 0, 1);
    return {
      name: device.getName(),
      freshness: typeof device.getDataFreshness === 'function' ? device.getDataFreshness() : null,
      duration,
      within,
      greenness,
      programmes: device.getProgrammes?.(),
      plan: device.getCostCarbonPlan(duration, within, greenness),
    };
  },

};
