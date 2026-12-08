// Vercel Serverless Function: Sinkronisasi Data Aktivitas Harian via Google Health API
async function refreshGoogleToken(refreshToken, customClientId = '', customClientSecret = '') {
  const clientId = process.env.GOOGLE_HEALTH_CLIENT_ID || process.env.FITBIT_CLIENT_ID || customClientId;
  const clientSecret = process.env.GOOGLE_HEALTH_CLIENT_SECRET || process.env.FITBIT_CLIENT_SECRET || customClientSecret;
  if (!clientId || !clientSecret || !refreshToken) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.access_token) return null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || refreshToken,
    expires_at: Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600)
  };
}

function getTodayStartAndEndIso() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  return {
    startTime: start.toISOString(),
    endTime: now.toISOString()
  };
}

function sumNumericFromData(obj, keys = []) {
  let total = 0;
  if (!obj || typeof obj !== 'object') return 0;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) total += v;
    else if (v && typeof v === 'object') {
      if (typeof v.value === 'number' && Number.isFinite(v.value)) total += v.value;
      if (typeof v.inCalories === 'number' && Number.isFinite(v.inCalories)) total += v.inCalories;
      if (typeof v.count === 'number' && Number.isFinite(v.count)) total += v.count;
      if (typeof v.steps === 'number' && Number.isFinite(v.steps)) total += v.steps;
      if (typeof v.durationMillis === 'number' && Number.isFinite(v.durationMillis)) total += v.durationMillis / 60000;
    }
  }
  return total;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const body = req.body || {};
  let accessToken = String(body.access_token || '').trim();
  const refreshToken = String(body.refresh_token || '').trim();
  const customClientId = String(body.fitbit_client_id || body.client_id || '').trim();
  const customClientSecret = String(body.fitbit_client_secret || body.client_secret || '').trim();
  let updatedTokens = null;

  if (!accessToken) {
    return res.status(400).json({ ok: false, error: 'Token Google Health API tidak valid. Silakan hubungkan ulang.' });
  }

  try {
    const { startTime, endTime } = getTodayStartAndEndIso();
    const aggregatePayload = {
      startTime,
      endTime,
      dataTypes: [
        'STEPS',
        'ACTIVE_CALORIES_BURNED',
        'TOTAL_CALORIES_BURNED',
        'ACTIVE_MINUTES'
      ]
    };

    let apiRes = await fetch('https://health.googleapis.com/v4/aggregateData:aggregate', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(aggregatePayload)
    });

    if (apiRes.status === 401 && refreshToken) {
      updatedTokens = await refreshGoogleToken(refreshToken, customClientId, customClientSecret);
      if (updatedTokens) {
        accessToken = updatedTokens.access_token;
        apiRes = await fetch('https://health.googleapis.com/v4/aggregateData:aggregate', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(aggregatePayload)
        });
      }
    }

    if (!apiRes.ok) {
      const errText = await apiRes.text().catch(() => '');
      return res.status(apiRes.status).json({
        ok: false,
        error: `Google Health API mengembalikan status ${apiRes.status}. Pastikan Google Health API sudah aktif di Google Cloud dan scope sudah diizinkan. ${errText.slice(0, 120)}`
      });
    }

    const data = await apiRes.json();
    let totalSteps = 0;
    let caloriesOut = 0;
    let activeMinutes = 0;

    const buckets = Array.isArray(data?.buckets) ? data.buckets : (Array.isArray(data?.results) ? data.results : [data]);
    for (const b of buckets) {
      if (!b || typeof b !== 'object') continue;
      totalSteps += sumNumericFromData(b, ['steps', 'stepCount', 'STEPS', 'count']);
      caloriesOut += sumNumericFromData(b, ['activeCaloriesBurned', 'totalCaloriesBurned', 'calories', 'ACTIVE_CALORIES_BURNED', 'TOTAL_CALORIES_BURNED']);
      activeMinutes += sumNumericFromData(b, ['activeMinutes', 'ACTIVE_MINUTES', 'durationMinutes']);

      if (Array.isArray(b.dataset)) {
        for (const ds of b.dataset) {
          const dtype = String(ds.dataTypeName || ds.dataType || '').toUpperCase();
          const pts = Array.isArray(ds.point) ? ds.point : (Array.isArray(ds.points) ? ds.points : []);
          for (const pt of pts) {
            const vals = Array.isArray(pt.value) ? pt.value : [pt.value];
            for (const item of vals) {
              const num = typeof item === 'number' ? item : Number(item?.fpVal ?? item?.intVal ?? item?.numericValue ?? 0);
              if (!Number.isFinite(num)) continue;
              if (dtype.includes('STEP')) totalSteps += num;
              else if (dtype.includes('CALOR')) caloriesOut += num;
              else if (dtype.includes('MINUTE') || dtype.includes('ACTIVE')) activeMinutes += num;
            }
          }
        }
      }
    }

    const estRunSteps = activeMinutes >= 15 ? Math.min(Math.round(totalSteps), Math.round(activeMinutes * 80)) : 0;
    const estWalkSteps = Math.max(0, Math.round(totalSteps) - estRunSteps);

    return res.status(200).json({
      ok: true,
      provider: 'fitbit',
      metrics: {
        calories_out_kcal: Math.round(caloriesOut),
        walk_steps: estWalkSteps,
        run_steps: estRunSteps,
        stand_minutes: Math.round(activeMinutes),
        last_synced_at: new Date().toISOString()
      },
      tokens: updatedTokens
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Gagal sinkronisasi data dari Google Health API.' });
  }
}
