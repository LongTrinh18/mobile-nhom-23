const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const root = path.resolve(__dirname, '..');
  const envPath = path.join(root, '.env');
  const vars = {};
  if (fs.existsSync(envPath)) for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(EXPO_PUBLIC_SUPABASE_[A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (match) vars[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || vars.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || vars.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || vars.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Public Supabase config missing');
  let publicKey = key.startsWith('sb_publishable_');
  if (!publicKey) {
    try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'; }
    catch { publicKey = false; }
  }
  if (!publicKey) throw new Error('Expected a publishable key or anon JWT');
  const base = new URL(url);
  if (base.protocol !== 'https:') throw new Error('HTTPS required');

  // Only SELECT endpoints and known read-only RPCs. Never send an authenticated session.
  const checks = [
    ['public_branches', 'GET', '/rest/v1/branches?select=*&limit=0'],
    ['public_availability', 'GET', '/rest/v1/v_inventory_available?select=*&limit=0'],
    ['anonymous_physical_inventory', 'GET', '/rest/v1/inventory?select=branch_id,variant_id,quantity,reserved_quantity&limit=1'],
    ...['get_admin_context', 'get_admin_products', 'get_admin_orders', 'get_admin_inventory',
      'get_stock_receipts', 'get_stock_operations', 'get_admin_support_inbox'].map(name => [name, 'POST', '/rest/v1/rpc/' + name]),
  ];
  const results = [];
  for (const [name, method, route] of checks) {
    try {
      const response = await fetch(new URL(route, base), {
        method, headers: { apikey: key, 'content-type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}), signal: AbortSignal.timeout(12000),
      });
      const body = await response.json().catch(() => null);
      const count = Array.isArray(body) ? body.length : null;
      const result = {
        name, http_status: response.status,
        ...(count !== null ? { returned_rows: count } : {}),
        ...(body && typeof body.code === 'string' ? { code: body.code } : {}),
      };
      if (name === 'anonymous_physical_inventory') result.exposure_detected = response.ok && count > 0;
      if (name.startsWith('get_')) result.anonymous_admin_access = response.ok;
      results.push(result);
    } catch (error) {
      results.push({ name, network_error: error.name || 'Error' });
    }
    // Deliberately omit row values, credentials, response messages and URLs.
    console.log(JSON.stringify(results.at(-1)));
  }
  const failed = results.some(r => r.exposure_detected || r.anonymous_admin_access);
  const unknown = results.some(r => r.network_error || (r.name.startsWith('public_') ? r.http_status !== 200
    : r.name.startsWith('get_') ? ![401, 403, 404].includes(r.http_status)
    : !([401, 403].includes(r.http_status) || (r.http_status === 200 && r.returned_rows === 0))));
  const report = {
    status: failed ? 'failed_anonymous_permissions' : unknown ? 'inconclusive' : 'anonymous_checks_passed',
    checked_at: new Date().toISOString(), used_service_role: false, authenticated_accounts_tested: false,
    notes: 'Public key only; no authenticated session. Row values omitted. RPC 404 does not establish authenticated availability.',
    checks: results,
  };
  const out = path.join(root, '.expo/integration-qa');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'live-anonymous-probe.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, authenticated_accounts_tested: false }));
  process.exitCode = failed ? 1 : unknown ? 2 : 0;
}
main().catch(error => {
  console.log(JSON.stringify({ status: 'probe_error', error: error.name || 'Error' }));
  process.exitCode = 2;
});
