// Browser client for POST /api/pvwatts (ADR 0002 §9). Owner: pv-resource-modeler.
// Call ONLY after the user ticked the consent control (REQ-ENG-03 AC1). Never throws. Holds no key.
// The engine never imports this module.

const URL_PATH = '/api/pvwatts';

/**
 * @param {{lat_deg:number, lon_deg:number, tilt_deg?:number, azimuth_deg?:number, losses_fraction?:number,
 *          array_type?:number, module_type?:number, dc_ac_ratio?:number, inverter_eff?:number}} params
 * @param {{fetchImpl?:typeof fetch, accessCode?:string|null}} [opts]
 * @returns {Promise<{ok:true, profile:object}|{ok:false, code:string, message:string}>}
 */
export async function fetchLiveProfile(params, { fetchImpl = globalThis.fetch, accessCode = null } = {}) {
  try {
    if (typeof fetchImpl !== 'function') return { ok: false, code: 'NO_FETCH', message: 'Live PV data is unavailable in this environment.' };
    const headers = { 'Content-Type': 'application/json' };
    if (accessCode) headers['X-Access-Code'] = String(accessCode);
    const res = await fetchImpl(URL_PATH, { method: 'POST', headers, body: JSON.stringify(params) });
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok || !body || body.ok !== true) {
      const e = body && body.error && typeof body.error === 'object' ? body.error : {};
      return {
        ok: false,
        code: typeof e.code === 'string' ? e.code : 'HTTP_' + String(res.status),
        message: typeof e.message === 'string' ? e.message : 'Live PV data could not be retrieved.',
      };
    }
    const p = body.profile;
    if (!p || !Array.isArray(p.dc_kwh_per_kwdc) || p.dc_kwh_per_kwdc.length !== 8760) {
      return { ok: false, code: 'BAD_RESPONSE_SHAPE', message: 'Live PV data had an unexpected shape.' };
    }
    return { ok: true, profile: p };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', message: 'Live PV data could not be retrieved.' };
  }
}
