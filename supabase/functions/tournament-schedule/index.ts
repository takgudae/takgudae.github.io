import { airping, iping, tagro } from './sources.mjs';
const names = ['아이핑', '에어핑', '타그로코리아'];
async function readSources() {
  const results = await Promise.allSettled([iping(), airping(), tagro()]);
  return {
    scope: 'national', sources: names, checkedAt: new Date().toISOString(),
    failed: names.filter((_, i) => results[i].status === 'rejected'),
    list: results.flatMap(r => r.status === 'fulfilled' ? r.value : [])
  };
}
let cache: Awaited<ReturnType<typeof readSources>> | undefined;
let pending: ReturnType<typeof readSources> | undefined;
Deno.serve(async req => {
  const headers = {'Access-Control-Allow-Origin':'*','Content-Type':'application/json','Cache-Control':'no-store'};
  if (req.method !== 'GET') return new Response(null, {status:405, headers});
  const ttl = cache?.failed.length ? 300000 : 3600000;
  if (!cache || Date.now() - Date.parse(cache.checkedAt) > ttl) {
    pending ??= readSources().finally(() => {pending = undefined;});
    cache = await pending;
  }
  return new Response(JSON.stringify(cache), {status: cache.failed.length === names.length ? 503 : 200, headers});
});

