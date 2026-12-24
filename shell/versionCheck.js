'use strict';

const { API_VERSION } = require('../backend/config/apiVersion');

// Un servidor sin /version es anterior a esta comprobación y no se admite.
async function checkServerVersion(serverUrl, { timeoutMs = 3000, fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`${serverUrl}/version`, { signal: AbortSignal.timeout(timeoutMs) });
    const data = res.ok ? await res.json() : null;
    return {
      compatible: data?.api === API_VERSION,
      serverApp: data?.app || null,
      serverApi: data?.api ?? null,
      clientApi: API_VERSION
    };
  } catch {
    return { compatible: false, serverApp: null, serverApi: null, clientApi: API_VERSION };
  }
}

module.exports = { checkServerVersion };
