'use strict';

const { widgetPriceBandOptions, withPriceBands } = require('../../lib/widgetPriceBands');

module.exports = {

  async getData({ homey, query }) {
    const driver = homey.drivers.getDriver('electricity');
    const devices = driver.getDevices();
    const wanted = query && query.id;
    if (!wanted && devices.length > 1) return { error: 'Choose a meter in widget settings.' };
    const device = wanted
      ? devices.find((d) => d.getData().id === wanted)
      : devices[0];
    if (wanted && !device) return { error: 'The selected electricity meter is no longer available.' };
    if (!device) return { error: 'No electricity meter added yet.' };
    const bandOptions = widgetPriceBandOptions({
      greenMax: query && query.green_max,
      yellowMax: query && query.yellow_max,
      orangeMax: query && query.orange_max,
      palette: query && query.palette,
    });
    const timeline = device.getTimeline?.();
    return {
      sessions: timeline?.sessions,
      dispatch: timeline?.dispatch,
      name: device.getName(),
      freshness: typeof device.getDataFreshness === 'function' ? device.getDataFreshness() : null,
      prices: withPriceBands(timeline?.prices ?? device.getUpcomingPrices(12), bandOptions)
        .map((p) => (p.price === null ? { ...p, band: 'unknown' } : p)),
      bandOptions,
    };
  },

};
