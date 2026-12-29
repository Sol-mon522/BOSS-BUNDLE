import { db, getSettingsMap, logApiActivity } from '../db.js';
import { buildSupplierAuthHeaders, fetchWithTimeout, getActiveSupplier, joinSupplierUrl } from './integrations.js';

const ALL_NETWORKS = ['MTN', 'TELECEL', 'AT - iShare', 'AT - BigTime'];
const CACHE_TTL_MS = 90 * 1000;

let cachedStatus = null;
let cachedAtMs = 0;
let inFlightCheck = null;

function stripHtmlTags(raw) {
  return String(raw || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapHomepageNetLabel(label) {
  const lower = String(label || '').trim().toLowerCase();
  if (!lower) return null;
  if (lower === 'mtn' || lower.includes('mtn')) return 'MTN';
  if (lower.includes('telecel') || lower.includes('vodafone')) return 'TELECEL';
  if (lower.includes('ishare')) return 'AT - iShare';
  if (lower.includes('bigtime') || lower.includes('big time')) return 'AT - BigTime';
  return null;
}

function mapBundleApiNetwork(code) {
  const up = String(code || '').trim().toUpperCase();
  if (up === 'MTN') return 'MTN';
  if (up === 'TELECEL') return 'TELECEL';
  if (up === 'AIRTELTIGO' || up === 'AT' || up === 'AT_ISHARE') return 'AT - iShare';
  if (up === 'AT_BIGTIME' || up === 'ATBT') return 'AT - BigTime';
  return null;
}

function formatNetworkList(networks) {
  if (!networks || networks.length === 0) return 'mobile data networks';
  if (networks.length === 1) return networks[0];
  if (networks.length === 2) return `${networks[0]} and ${networks[1]}`;
  return `${networks.slice(0, -1).join(', ')}, and ${networks[networks.length - 1]}`;
}

function buildEmpatheticCopy({ overallStatus, affectedNetworks, speedNotice, supplierName, customMessage }) {
  const netList = formatNetworkList(affectedNetworks);
  const allAffected = affectedNetworks.length >= ALL_NETWORKS.length;

  let headline = 'Live Telecom Network Update';
  let message = '';

  if (customMessage) {
    if (overallStatus === 'outage' || overallStatus === 'maintenance') {
      headline = affectedNetworks.length
        ? `Temporary ${netList} Maintenance — Thank You for Your Patience`
        : 'Temporary Telecom Maintenance — Thank You for Your Patience';
    } else {
      headline = 'Important Network Delivery Update';
    }
    message = customMessage;
  } else if (overallStatus === 'outage') {
    headline = allAffected
      ? 'Temporary Supplier Connection Issue — We Appreciate Your Patience'
      : `Temporary ${netList} Service Disruption — Thank You for Understanding`;
    message = allAffected
      ? `Dear valued customer, we noticed our upstream telecom supplier (${supplierName}) is currently experiencing a temporary service outage. We completely understand how frustrating delays can feel when you need data urgently, and our team is actively monitoring things until normal instant delivery resumes.`
      : `Dear valued customer, ${netList} bundle fulfillment is temporarily unavailable from our telecom supplier right now. We truly understand how important staying connected is, and we sincerely thank you for bearing with us while the network team restores service.`;
  } else if (overallStatus === 'maintenance') {
    headline = allAffected
      ? 'Scheduled Telecom Maintenance Underway'
      : `${netList} Maintenance Notice — Thank You for Your Patience`;
    message = allAffected
      ? `Dear valued customer, our upstream telecom partner (${supplierName}) is currently performing maintenance to keep bundle deliveries reliable. We truly appreciate your patience and understanding — normal fast service will resume shortly.`
      : `Dear valued customer, ${netList} is currently undergoing temporary telecom maintenance on our supplier's end${affectedNetworks.length < ALL_NETWORKS.length ? ' (other networks remain available as normal)' : ''}. We really appreciate your patience while the telecom engineers wrap this up.`;
  } else if (overallStatus === 'delayed') {
    headline = `Heads Up: ${affectedNetworks.length && !allAffected ? `${netList} ` : ''}Deliveries Are Slower Than Usual`;
    const speedTail = speedNotice ? ` Our supplier currently reports: "${speedNotice}".` : '';
    message = `We want to be transparent with you before you place an order: mobile data delivery through our telecom supplier is taking a little longer than usual right now.${speedTail} We truly understand your time is valuable — thank you so much for your patience while orders clear in the queue.`;
  } else if (overallStatus === 'degraded') {
    headline = `${netList} Experiencing Intermittent Vendor Delays`;
    message = `Dear valued customer, we detected recent processing delays or unapproved-number hold-ups on ${netList} from our telecom supplier. We understand how inconvenient waiting can be, and we are watching every order closely so nothing falls through the cracks.`;
  }

  return {
    headline,
    message,
    reassurancePoints: [
      'Your payments and wallet balance are 100% safe — every transaction is tracked automatically.',
      'If an MTN number awaits approval or a vendor delays an order, our system retries automatically or refunds you cleanly.',
      'Need an urgent update? Use Track Order anytime or message our WhatsApp support team directly.',
    ],
  };
}

async function inspectSupplierPublicSite(siteOrigin) {
  const result = {
    checked: false,
    reachable: true,
    httpStatus: 0,
    maintenanceDetected: false,
    maintenanceReason: '',
    delayDetected: false,
    speedNotice: '',
    sampleDelays: [],
    networksOnSale: null, // null = could not parse; string[] = parsed networks
    error: '',
  };

  try {
    const res = await fetchWithTimeout(siteOrigin, { method: 'GET', headers: { Accept: 'text/html' } }, 8000);
    result.checked = true;
    result.httpStatus = res.status;

    const html = await res.text();
    if (res.status >= 500 || !res.ok) {
      result.reachable = res.status < 500;
      if (res.status >= 500 || res.status === 503 || res.status === 502) {
        result.maintenanceDetected = true;
        result.maintenanceReason = `${siteOrigin} returned HTTP ${res.status}`;
      }
    }

    const visibleText = stripHtmlTags(html);

    // Check explicit maintenance wording in title/banner/page
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const titleText = stripHtmlTags(titleMatch?.[1] || '');
    const maintMatch =
      titleText.match(/(maintenance|unavailable|offline|down)/i) ||
      visibleText.match(
        /\b(under maintenance|scheduled maintenance|currently under maintenance|temporarily unavailable|system maintenance|service is temporarily down|be back shortly|down for maintenance)\b/i
      );
    if (maintMatch) {
      result.maintenanceDetected = true;
      result.maintenanceReason = `Supplier notice detected: "${maintMatch[0]}"`;
    }

    // Check OrderMart's live delivery speed banner (.bx-speed)
    const speedBlockMatch = html.match(/<div[^>]*class=["'][^"']*bx-speed[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(?:<\/div>|<input|<div class="bx-nets")/i);
    const speedClassMatch = html.match(/<div[^>]*class=["']([^"']*bx-speed[^"']*)["'][^>]*>/i);
    const speedClasses = String(speedClassMatch?.[1] || '').toLowerCase();

    if (speedBlockMatch || speedClasses) {
      const speedChunk = speedBlockMatch ? stripHtmlTags(speedBlockMatch[1]) : '';
      const isSlowOrDown =
        speedClasses.includes('is-slow') ||
        speedClasses.includes('is-down') ||
        speedClasses.includes('is-delayed') ||
        /delays?\s*right\s*now|longer\s*than\s*usual|delayed|slow|maintenance|paused|temporarily/i.test(speedChunk);

      if (isSlowOrDown) {
        result.delayDetected = true;
        const nowMatch = html.match(/<div[^>]*class=["'][^"']*bx-now[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
        const nowText = stripHtmlTags(nowMatch?.[1] || '');
        const headMatch = html.match(/<div[^>]*class=["'][^"']*bx-speed-h[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
        const headText = stripHtmlTags(headMatch?.[1] || '');
        result.speedNotice = nowText || headText || speedChunk.slice(0, 140) || 'Delays right now';

        const proofMatches = [...html.matchAll(/<span[^>]*class=["'][^"']*bx-took[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)];
        result.sampleDelays = proofMatches.slice(0, 2).map((m) => stripHtmlTags(m[1])).filter(Boolean);
      }
    }

    // Parse "Networks on sale now:" pills on OrderMart homepage
    const netsBlockMatch = html.match(/<p[^>]*class=["'][^"']*pub-nets[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    if (netsBlockMatch) {
      const pills = [...netsBlockMatch[1].matchAll(/<span[^>]*class=["'][^"']*pub-net[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)];
      const mapped = pills.map((m) => mapHomepageNetLabel(stripHtmlTags(m[1]))).filter(Boolean);
      if (mapped.length > 0 || pills.length > 0) {
        result.networksOnSale = [...new Set(mapped)];
      }
    }
  } catch (err) {
    result.checked = true;
    result.reachable = false;
    result.error = err?.message || 'Unable to reach supplier website';
  }

  return result;
}

async function inspectSupplierBundlesApi(supplier) {
  const result = {
    checked: false,
    ok: false,
    httpStatus: 0,
    activeNetworks: null, // null = couldn't verify (e.g., no key); string[] = verified active networks
    bundleCount: 0,
    error: '',
  };

  if (!supplier?.base_url || !supplier?.api_key) {
    return result;
  }

  const testPath = supplier.test_endpoint_path || '/bundles';
  const url = joinSupplierUrl(supplier.base_url, testPath);
  const headers = buildSupplierAuthHeaders(supplier, false);

  try {
    const res = await fetchWithTimeout(url, { method: 'GET', headers }, 8000);
    result.checked = true;
    result.httpStatus = res.status;
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    if (res.ok && parsed && Array.isArray(parsed.data)) {
      result.ok = true;
      result.bundleCount = parsed.data.length;
      const found = new Set();
      for (const item of parsed.data) {
        const net = mapBundleApiNetwork(item?.network || item?.code?.split('-')[0]);
        if (net) found.add(net);
      }
      result.activeNetworks = [...found];
    } else if (res.status >= 500) {
      result.error = `Supplier API HTTP ${res.status}`;
    } else if (res.status === 401 || res.status === 403) {
      result.error = `Supplier API key unauthorized/rejected (HTTP ${res.status})`;
    } else if (!res.ok) {
      result.error = parsed?.error?.message || `Supplier API returned HTTP ${res.status}`;
    }
  } catch (err) {
    result.checked = true;
    result.error = err?.message || 'Supplier API unreachable';
  }

  return result;
}

function inspectRecentLocalSignals() {
  // Look at last 45 minutes of orders for repeated vendor-side failures/unapproved issues
  const sinceIso = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  const recentOrders = db
    .prepare(
      `SELECT network, status, fulfillment_response
       FROM orders
       WHERE datetime(created_at) >= datetime(?)
         AND status IN ('Failed', 'Awaiting approval', 'Pending')`
    )
    .all(sinceIso);

  const networkIssueCounts = {};
  let awaitingMtnCount = 0;
  let internalWalletWarning = '';

  for (const ord of recentOrders) {
    const resp = String(ord.fulfillment_response || '');
    const isLowSupplierWallet = /INSUFFICIENT_BALANCE|wallet balance|low balance/i.test(resp);
    if (isLowSupplierWallet) {
      internalWalletWarning = 'Supplier API reported low reseller wallet balance (INSUFFICIENT_BALANCE).';
      continue;
    }
    if (ord.status === 'Awaiting approval' && /MTN/i.test(ord.network)) {
      awaitingMtnCount += 1;
    }
    if (ord.status === 'Failed' || /HTTP 5\d\d|timed out|maintenance|unavailable/i.test(resp)) {
      networkIssueCounts[ord.network] = (networkIssueCounts[ord.network] || 0) + 1;
    }
  }

  // Also check recent supplier API 5xx / timeout errors
  const recentApiErrors = db
    .prepare(
      `SELECT status_code, summary
       FROM api_logs
       WHERE category = 'supplier'
         AND success = 0
         AND datetime(created_at) >= datetime(?)
       ORDER BY id DESC LIMIT 10`
    )
    .all(sinceIso);

  const consecutiveApiOutages = recentApiErrors.filter(
    (l) => Number(l.status_code) >= 500 || Number(l.status_code) === 0
  ).length;

  return {
    networkIssueCounts,
    awaitingMtnCount,
    consecutiveApiOutages,
    internalWalletWarning,
  };
}

async function computeNetworkMonitorStatus() {
  const settings = getSettingsMap();
  const mode = settings.network_monitor_mode || 'auto'; // auto | manual_maintenance | manual_delayed | manual_outage | disabled
  const manualNetworksRaw = String(settings.network_monitor_networks || '').trim();
  const manualNetworks = manualNetworksRaw
    ? manualNetworksRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => ALL_NETWORKS.includes(s))
    : [];
  const customMessage = String(settings.network_monitor_custom_message || '').trim();

  const supplier = getActiveSupplier();
  let supplierOrigin = 'https://ordermartgh.com';
  try {
    if (supplier?.base_url) {
      supplierOrigin = new URL(supplier.base_url).origin;
    }
  } catch {
    supplierOrigin = 'https://ordermartgh.com';
  }

  const [siteCheck, apiCheck] = await Promise.all([
    inspectSupplierPublicSite(supplierOrigin),
    inspectSupplierBundlesApi(supplier),
  ]);
  const localSignals = inspectRecentLocalSignals();

  const networks = {};
  for (const net of ALL_NETWORKS) {
    networks[net] = {
      status: 'operational',
      label: 'Normal Speed',
      detail: '',
    };
  }

  const affectedSet = new Set();
  const adminNotes = [];
  if (localSignals.internalWalletWarning) {
    adminNotes.push(localSignals.internalWalletWarning);
  }
  if (apiCheck.error) {
    adminNotes.push(apiCheck.error);
  }
  if (siteCheck.maintenanceReason) {
    adminNotes.push(siteCheck.maintenanceReason);
  }
  if (siteCheck.speedNotice) {
    adminNotes.push(`OrderMart live speed indicator: "${siteCheck.speedNotice}"`);
  }

  // Evaluate missing/disabled networks from OrderMart public site and /bundles API
  for (const net of ALL_NETWORKS) {
    const missingOnSite = Array.isArray(siteCheck.networksOnSale) && !siteCheck.networksOnSale.includes(net);
    const missingInApi = Array.isArray(apiCheck.activeNetworks) && !apiCheck.activeNetworks.includes(net);

    if (missingOnSite || missingInApi) {
      networks[net] = {
        status: 'maintenance',
        label: 'Maintenance / Paused',
        detail: `${net} is temporarily switched off on our upstream supplier.`,
      };
      affectedSet.add(net);
    }
  }

  // Evaluate overall supplier reachability / maintenance
  let overallStatus = 'operational';
  let severity = 'ok';

  if (mode === 'manual_outage') {
    overallStatus = 'outage';
    severity = 'critical';
    const targets = manualNetworks.length ? manualNetworks : ALL_NETWORKS;
    for (const net of targets) {
      affectedSet.add(net);
      networks[net] = {
        status: 'outage',
        label: 'Service Disruption',
        detail: `${net} is currently experiencing a temporary service outage.`,
      };
    }
  } else if (mode === 'manual_maintenance') {
    overallStatus = 'maintenance';
    severity = 'warning';
    const targets = manualNetworks.length ? manualNetworks : ALL_NETWORKS;
    for (const net of targets) {
      affectedSet.add(net);
      networks[net] = {
        status: 'maintenance',
        label: 'Under Maintenance',
        detail: `${net} is undergoing temporary telecom maintenance.`,
      };
    }
  } else if (mode === 'manual_delayed') {
    overallStatus = 'delayed';
    severity = 'warning';
    const targets = manualNetworks.length ? manualNetworks : ALL_NETWORKS;
    for (const net of targets) {
      affectedSet.add(net);
      networks[net] = {
        status: 'delayed',
        label: 'Slower Than Usual',
        detail: `${net} orders are clearing more slowly than usual.`,
      };
    }
  } else {
    // Automatic live detection
    const supplierDown = (!siteCheck.reachable && !apiCheck.ok) || siteCheck.httpStatus >= 500 || apiCheck.httpStatus >= 500;

    if (siteCheck.maintenanceDetected || (supplierDown && localSignals.consecutiveApiOutages >= 2)) {
      overallStatus = supplierDown ? 'outage' : 'maintenance';
      severity = supplierDown ? 'critical' : 'warning';
      for (const net of ALL_NETWORKS) {
        affectedSet.add(net);
        networks[net] = {
          status: overallStatus,
          label: supplierDown ? 'Temporarily Down' : 'Maintenance',
          detail: siteCheck.maintenanceReason || 'Upstream supplier undergoing maintenance.',
        };
      }
    } else if (affectedSet.size > 0) {
      // One or more specific telecoms (e.g. MTN) paused/removed by OrderMart
      overallStatus = 'maintenance';
      severity = 'warning';
    } else if (siteCheck.delayDetected) {
      overallStatus = 'delayed';
      severity = 'warning';
      for (const net of ALL_NETWORKS) {
        affectedSet.add(net);
        networks[net] = {
          status: 'delayed',
          label: 'Delays Right Now',
          detail: siteCheck.speedNotice || 'Deliveries are taking longer than usual.',
        };
      }
    } else {
      // Check recent local vendor errors/MTN approvals surge
      for (const [net, count] of Object.entries(localSignals.networkIssueCounts)) {
        if (count >= 2 && ALL_NETWORKS.includes(net)) {
          affectedSet.add(net);
          networks[net] = {
            status: 'degraded',
            label: 'Intermittent Delays',
            detail: `Recent ${net} orders reported vendor delays.`,
          };
          overallStatus = 'degraded';
          severity = 'warning';
        }
      }
      if (localSignals.awaitingMtnCount >= 3 && !affectedSet.has('MTN')) {
        affectedSet.add('MTN');
        networks.MTN = {
          status: 'degraded',
          label: 'MTN Approval Queue',
          detail: `${localSignals.awaitingMtnCount} recent MTN orders awaiting MTN number approval.`,
        };
        overallStatus = 'degraded';
        severity = 'warning';
      }
    }
  }

  const affectedNetworks = [...affectedSet];
  const hasAlert = mode !== 'disabled' && overallStatus !== 'operational';

  const copy = hasAlert
    ? buildEmpatheticCopy({
        overallStatus,
        affectedNetworks,
        speedNotice: siteCheck.speedNotice,
        supplierName: supplier?.name || 'OrderMart GH',
        customMessage,
      })
    : {
        headline: 'All Telecom Networks Operating Normally',
        message: 'MTN, Telecel, and AirtelTigo bundle deliveries are running smoothly.',
        reassurancePoints: [],
      };

  const todayBucket = new Date().toISOString().slice(0, 13); // hour bucket so persistent issues refresh gently across logins
  const incidentKey = hasAlert
    ? `${overallStatus}:${affectedNetworks.join('|') || 'all'}:${mode}:${todayBucket}`
    : 'operational';

  const payload = {
    hasAlert,
    mode,
    overallStatus,
    severity,
    supplierName: supplier?.name || 'OrderMart GH',
    supplierOrigin,
    supplierReachable: siteCheck.reachable,
    supplierSpeedNotice: siteCheck.speedNotice,
    sampleDelays: siteCheck.sampleDelays,
    affectedNetworks,
    networks,
    headline: copy.headline,
    message: copy.message,
    reassurancePoints: copy.reassurancePoints,
    incidentKey,
    checkedAt: new Date().toISOString(),
    adminDetails: adminNotes.join(' | '),
    rawSignals: {
      siteHttpStatus: siteCheck.httpStatus,
      siteNetworksOnSale: siteCheck.networksOnSale,
      apiHttpStatus: apiCheck.httpStatus,
      apiBundleCount: apiCheck.bundleCount,
      apiActiveNetworks: apiCheck.activeNetworks,
      awaitingMtnCount: localSignals.awaitingMtnCount,
      consecutiveApiOutages: localSignals.consecutiveApiOutages,
    },
  };

  if (hasAlert) {
    logApiActivity(
      'monitor',
      supplier?.name || 'OrderMart GH',
      `GET ${supplierOrigin}`,
      siteCheck.httpStatus || 200,
      true,
      `[${overallStatus}] ${affectedNetworks.join(', ') || 'All networks'} — ${siteCheck.speedNotice || copy.headline}`
    );
  }

  return payload;
}

export async function getNetworkMonitorStatus(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedStatus && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedStatus;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  inFlightCheck = computeNetworkMonitorStatus()
    .then((res) => {
      cachedStatus = res;
      cachedAtMs = Date.now();
      return res;
    })
    .finally(() => {
      inFlightCheck = null;
    });

  return inFlightCheck;
}

export function clearNetworkMonitorCache() {
  cachedStatus = null;
  cachedAtMs = 0;
}

export function sanitizePublicNetworkStatus(status, includeAdminDetails = false) {
  if (!status) return null;
  if (includeAdminDetails) return status;
  const { adminDetails: _a, rawSignals: _r, ...publicView } = status;
  return publicView;
}
