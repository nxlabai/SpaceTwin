/** Canonical quantities and the only unit each may be stored in. Kept apart from the schemas so that the page can use it without them. */
export const QUANTITY_UNITS = {
  temperature: '°C',
  relativeHumidity: '%',
  humidityRatio: 'kg/kg',
  pm25: 'µg/m³',
  pm10: 'µg/m³',
  co2: 'ppm',
  tvoc: 'µg/m³',
} as const;
