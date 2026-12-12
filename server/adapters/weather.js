'use strict';
// Free weather for the sunscreen reminder: Open-Meteo forecast API, no key needed.
// GET https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&daily=temperature_2m_max,uv_index_max&timezone=Asia/Kolkata
// Docs: https://open-meteo.com/en/docs (free for non-commercial use, CC BY 4.0 attribution).
// If the weather cannot be fetched, the reminder still shows, without the weather part.
const URL_BASE = 'https://api.open-meteo.com/v1/forecast';
const HOT_C = 35; // a hot day, degrees C
const HIGH_UV = 6; // WHO UV index: 6 and above is high
const cache = new Map();

function place() {
  const lat = Number(process.env.WEATHER_LAT);
  const lon = Number(process.env.WEATHER_LON);
  return {
    lat: Number.isFinite(lat) && process.env.WEATHER_LAT ? lat : 17.385,
    lon: Number.isFinite(lon) && process.env.WEATHER_LON ? lon : 78.4867,
    name: (process.env.WEATHER_PLACE || '').trim() || 'Hyderabad',
  };
}

// The day's forecast: { tempMax, uvMax, source: 'open-meteo' } or { source: 'offline' }.
async function forecast(date, { fetchImpl = fetch, where = place() } = {}) {
  const off = { source: 'offline', place: where.name, date };
  if (/^(1|true|yes)$/i.test(String(process.env.WEATHER_OFFLINE || '').trim())) return off;
  const key = `${where.lat},${where.lon},${date}`;
  if (cache.has(key)) return cache.get(key);
  const url = `${URL_BASE}?latitude=${where.lat}&longitude=${where.lon}&daily=temperature_2m_max,uv_index_max&timezone=Asia%2FKolkata&forecast_days=7`;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return off;
    const json = await res.json();
    const daily = (json && json.daily) || {};
    const i = (daily.time || []).indexOf(date);
    if (i < 0) return off;
    const tempMax = Number((daily.temperature_2m_max || [])[i]);
    const uvMax = Number((daily.uv_index_max || [])[i]);
    const out = { source: 'open-meteo', place: where.name, date,
      tempMax: Number.isFinite(tempMax) ? tempMax : null, uvMax: Number.isFinite(uvMax) ? uvMax : null };
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    cache.set(key, out);
    return out;
  } catch {
    return off;
  }
}

const isHot = (f) => !!f && ((f.tempMax !== null && f.tempMax >= HOT_C) || (f.uvMax !== null && f.uvMax >= HIGH_UV));

// The sunscreen notification text for a forecast.
function sunscreenMessage(f) {
  if (isHot(f)) {
    const facts = [f.uvMax !== null ? `UV ${Math.round(f.uvMax)}` : '', f.tempMax !== null ? `${Math.round(f.tempMax)} C` : ''].filter(Boolean).join(', ');
    return { hot: true, text: `Hot or high UV today${facts ? ` (${facts})` : ''}. Carry sunscreen and reapply every 2 hours.` };
  }
  if (f && f.source === 'open-meteo') return { hot: false, text: 'Apply before you go out.' };
  return { hot: false, text: 'Apply before you go out. Weather not available.' };
}

function clearCache() { cache.clear(); }

module.exports = { forecast, sunscreenMessage, isHot, place, clearCache, HOT_C, HIGH_UV };
