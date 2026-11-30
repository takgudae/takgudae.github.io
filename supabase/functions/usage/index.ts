const url = Deno.env.get('SUPABASE_URL')!;
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'apikey, authorization, content-type','Cache-Control':'no-store'};
const reply = (value: unknown, status = 200) => Response.json(value, {status, headers});
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, {headers});
  if (req.method !== 'POST') return reply({error:'method'}, 405);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.code !== 'string' || !body.code.length || body.code.length > 128 || !['stats','pulse'].includes(body.action)) return reply({error:'invalid'}, 400);
  const pulse = body.action === 'pulse';
  if (pulse && (typeof body.device !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.device))) return reply({error:'invalid_device'},400);
  try {
    const gate = await fetch(url+'/functions/v1/api',{method:'POST',headers:{apikey:Deno.env.get('SUPABASE_ANON_KEY')!,'Content-Type':'application/json'},body:JSON.stringify({action:'hello',code:body.code})});
    if (!gate.ok) return reply({error:'gate'}, gate.status);
    const access = await gate.json();
    if (typeof access.admin !== 'boolean') return reply({error:'gate'},403);
    if (!pulse && !access.admin) return reply({error:'admin_only'},403);
    const rpc = await fetch(url+'/rest/v1/rpc/takgu_usage_'+(pulse?'pulse':'stats'),{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify(pulse?{p_device:body.device}:{})});
    if (!rpc.ok) return reply({error:'aggregate_unavailable'},503);
    return reply(pulse ? {ok:true} : await rpc.json());
  } catch { return reply({error:'unavailable'},503); }
});
