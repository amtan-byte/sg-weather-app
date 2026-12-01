const REGIONS = [
  { id: 'woodlands', name: 'Woodlands', lat: 1.4382, lon: 103.7890, area: 'Woodlands' },
  { id: 'jurong-west', name: 'Jurong West', lat: 1.3404, lon: 103.7090, area: 'Jurong West' },
  { id: 'central', name: 'Central', lat: 1.3521, lon: 103.8198, area: 'Central Water Catchment' },
  { id: 'changi', name: 'Changi', lat: 1.3644, lon: 103.9915, area: 'Changi' },
  { id: 'telok-blangah', name: 'Telok Blangah', lat: 1.2706, lon: 103.8098, area: 'Bukit Merah' }
];

function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findNearestValue(region, stations, readings) {
  if (!stations?.length || !readings?.length) return null;
  const readingMap = new Map(readings.map(r => [r.stationId || r.station_id, r.value]));
  let closest = null;
  let minDist = Infinity;

  for (const s of stations) {
    const val = readingMap.get(s.id);
    if (val === undefined || val === null) continue;
    const sLat = s.location?.latitude ?? s.labelLocation?.latitude;
    const sLon = s.location?.longitude ?? s.labelLocation?.longitude;
    if (sLat == null || sLon == null) continue;
    const dist = getDistance(region.lat, region.lon, sLat, sLon);
    if (dist < minDist) {
      minDist = dist;
      closest = val;
    }
  }
  return closest;
}

function calcFeelsLike(tempC, humidity, windKnots) {
  if (tempC == null || humidity == null) return tempC;
  const windMs = (windKnots ?? 5) * 0.514444;
  const e = (humidity / 100) * 6.105 * Math.exp((17.27 * tempC) / (237.7 + tempC));
  const apparent = tempC + 0.33 * e - 0.70 * windMs - 4.00;
  return Math.round(apparent);
}

function mapForecastToIcon(forecastText, rainfallMm, isNight) {
  const f = (forecastText || '').toLowerCase();
  if (f.includes('thundery')) return 'thundery-showers.png';
  if (f.includes('rain') || f.includes('shower') || (rainfallMm && rainfallMm > 0)) return 'rain.png';
  if (f.includes('windy')) return 'windy.png';
  if (f.includes('partly cloudy')) return isNight ? 'partly-cloudy-night.png' : 'partly-cloudy.png';
  if (f.includes('cloudy') || f.includes('overcast') || f.includes('hazy')) return 'cloudy.png';
  if (f.includes('fair') || f.includes('sunny')) return isNight ? 'night-clear.png' : 'sunny.png';
  return isNight ? 'partly-cloudy-night.png' : 'partly-cloudy.png';
}

function getUvLabel(uv) {
  if (uv >= 11) return `UV: ${uv}\nExtreme`;
  if (uv >= 8) return `UV: ${uv}\nVery High`;
  if (uv >= 6) return `UV: ${uv}\nHigh`;
  return '';
}

export async function onRequestGet({ env }) {
  const headers = { 'Accept': 'application/json' };
  if (env.DATA_GOV_API_KEY) {
    headers['x-api-key'] = env.DATA_GOV_API_KEY;
  }

  const base = 'https://api-open.data.gov.sg/v2/real-time/api';
  const endpoints = [
    `${base}/air-temperature`,
    `${base}/relative-humidity`,
    `${base}/rainfall`,
    `${base}/wind-speed`,
    `${base}/two-hr-forecast`,
    `${base}/uv`,
    `${base}/weather?api=wbgt`
  ];

  try {
    const responses = await Promise.all(
      endpoints.map(url => fetch(url, { headers }).then(r => r.ok ? r.json() : null).catch(() => null))
    );

    const [tempRes, humRes, rainRes, windRes, forecastRes, uvRes, wbgtRes] = responses;

    const tempStations = tempRes?.data?.stations || [];
    const tempReadings = tempRes?.data?.readings?.[0]?.data || [];

    const humStations = humRes?.data?.stations || [];
    const humReadings = humRes?.data?.readings?.[0]?.data || [];

    const rainStations = rainRes?.data?.stations || [];
    const rainReadings = rainRes?.data?.readings?.[0]?.data || [];

    const windStations = windRes?.data?.stations || [];
    const windReadings = windRes?.data?.readings?.[0]?.data || [];

    const forecastItems = forecastRes?.data?.items?.[0]?.forecasts || [];
    const forecastMap = new Map(forecastItems.map(item => [item.area.toLowerCase(), item.forecast]));

    // Latest hourly UV reading
    const uvRecords = uvRes?.data?.records?.[0]?.index || [];
    const latestUv = uvRecords.length ? uvRecords[0].value : null;

    // WBGT Heat Stress readings
    const wbgtRecords = wbgtRes?.data?.records?.[0]?.item?.readings || [];

    // Check Singapore Time (UTC+8) for day/night icon fallback
    const sgHour = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours();
    const isNight = sgHour >= 19 || sgHour < 7;

    const regionsData = REGIONS.map(region => {
      const temp = findNearestValue(region, tempStations, tempReadings);
      const humidity = findNearestValue(region, humStations, humReadings);
      const rainfall = findNearestValue(region, rainStations, rainReadings) ?? 0;
      const wind = findNearestValue(region, windStations, windReadings);
      const feelsLike = calcFeelsLike(temp, humidity, wind);

      const forecast = forecastMap.get(region.area.toLowerCase()) ||
                       forecastMap.get(region.name.toLowerCase()) ||
                       'Partly Cloudy';

      const icon = mapForecastToIcon(forecast, rainfall, isNight);

      // Check nearest WBGT station for Heat Stress (>= 31°C Moderate, >= 33°C High)
      let nearestWbgt = null;
      let minWbgtDist = Infinity;
      for (const w of wbgtRecords) {
        const wLat = parseFloat(w.location?.latitude);
        const wLon = parseFloat(w.location?.longitude);
        const wVal = parseFloat(w.wbgt);
        if (!isNaN(wLat) && !isNaN(wLon) && !isNaN(wVal)) {
          const d = getDistance(region.lat, region.lon, wLat, wLon);
          if (d < minWbgtDist) {
            minWbgtDist = d;
            nearestWbgt = wVal;
          }
        }
      }

      // Determine clean internal icon badge text
      let overlayText = '';
      if (rainfall > 0) {
        overlayText = `${rainfall.toFixed(1)} mm`;
      } else if (nearestWbgt !== null && nearestWbgt >= 33) {
        overlayText = 'High Heat\nStress';
      } else if (nearestWbgt !== null && nearestWbgt >= 31) {
        overlayText = 'Mod Heat\nStress';
      } else if (!isNight && latestUv !== null && latestUv >= 6 && (icon === 'sunny.png' || icon === 'partly-cloudy.png')) {
        overlayText = getUvLabel(latestUv);
      }

      // Clean up "(Day)" or "(Night)" suffix for the pill text
      const cleanForecast = forecast.replace(/\s*\((Day|Night)\)/i, '');

      return {
        id: region.id,
        name: region.name,
        temp: temp !== null ? Math.round(temp) : '--',
        feelsLike: feelsLike !== null ? feelsLike : '--',
        humidity: humidity !== null ? Math.round(humidity) : '--',
        rainfall,
        forecast: cleanForecast,
        icon,
        overlayText
      };
    });

    const payload = {
      updatedAt: new Date().toISOString(),
      regions: regionsData
    };

    return new Response(JSON.stringify(payload), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=300, s-maxage=300'
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'Failed to fetch NEA weather data' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}