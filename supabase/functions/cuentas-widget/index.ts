// Widget de iPhone: devuelve el resumen del Dashboard (cuentas_widget_resumen).
// Desplegar con "Verify JWT" DESACTIVADO: la única llave es la cabecera x-widget-token.
// Sin secrets propios: usa SUPABASE_URL y SUPABASE_ANON_KEY, que Supabase pone solo.
const JSONH = { 'Content-Type': 'application/json' };

Deno.serve(async (req) => {
  const raw = req.headers.get('x-widget-token') || '';
  const tok = raw.replace(/^Bearer\s+/i, '').trim();
  if (tok.length < 20) return new Response(JSON.stringify({ error: 'Falta la clave del widget' }), { status: 401, headers: JSONH });
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const r = await fetch(`${url}/rest/v1/rpc/cuentas_widget_resumen`, {
    method: 'POST',
    headers: { ...JSONH, apikey: anon, Authorization: `Bearer ${anon}`, 'x-widget-token': tok },
    body: '{}',
  });
  return new Response(await r.text(), { status: r.status, headers: JSONH });
});
