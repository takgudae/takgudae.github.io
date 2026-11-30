// Public competition notices only; fixed upstreams, with no account or roster data.
const cities = '춘천 원주 강릉 동해 태백 속초 삼척 홍천 횡성 영월 평창 정선 철원 화천 양구 인제 고성 양양'.split(' ');
const clean = (s: string) => s.replace(/<!--[\s\S]*?-->|<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const iso = (y: string,m: string,d: string) => [y,m.padStart(2,'0'),d.padStart(2,'0')].join('-');
async function html(url: string, encoding: string) {
  const r = await fetch(url,{signal:AbortSignal.timeout(9000),headers:{'User-Agent':'Mozilla/5.0 (Takgu tournament schedule)'}});
  if (!r.ok) throw Error('upstream');
  return new TextDecoder(encoding).decode(await r.arrayBuffer());
}
async function iping() {
  const list = [];
  for (const page of [1,2,3,4]) {
    const s = await html('https://www.iping.club/?pg=competition&m=3&cPage='+page,'euc-kr');
    if (!s.includes('pg=CV')) throw Error('source format');
    for (const [row] of s.matchAll(/<tr\b[^>]*>(?:(?!<tr\b)[\s\S])*?<\/tr>/gi)) {
      const link = row.match(/\?id=(\d+)&pg=(CV2?)&m=3[^>]*>\s*\[강원[^\]]*\]\s*([^<]+)/);
      if (!link) continue;
      const date = clean(row).match(/(\d{2})\/(\d{1,2})\/(\d{1,2})\([가-힣]\)(?:\s*~\s*(?:(\d{2})\/)?(?:(\d{1,2})\/)?(\d{1,2})\([가-힣]\))?/);
      if (!date) continue;
      const [,y,m,d,ey,em,ed] = date;
      const title = clean(link[3]);
      list.push({id:'I'+link[1],title,d:iso('20'+y,m,d),e:ed?iso('20'+(ey||y),em||m,ed):iso('20'+y,m,d),city:cities.find(c=>title.includes(c))||'',url:'https://www.iping.club/?id='+link[1]+'&pg='+link[2]+'&m=3',src:'아이핑'});
    }
  }
  return list;
}
async function airping() {
  const s = await html('https://airping.co.kr/04match/02.php','utf-8');
  if (!s.includes('view_btn_text') || !s.includes('list_date')) throw Error('source format');
  const list = [];
  for (const [row] of s.matchAll(/<li\b[^>]*>(?:(?!<li\b)[\s\S])*?<\/li>/gi)) {
    const link = row.match(/class="view_btn" href="\?idx=(\d+)[^"]*bbscode=(\w+)/);
    const title = clean(row.match(/class="view_btn_text">([\s\S]*?)<\/a>/)?.[1]||'');
    const place = clean(row.match(/class="list_box list_area">[\s\S]*?class="date_inner">([^<]*)/)?.[1]||'');
    const address = row.match(/data-addr="([^"]*)"/)?.[1]||'';
    const location = address+' '+place+' '+title;
    const city = cities.find(c=>location.includes(c))||'';
    if (!link || !title || (!city && !location.includes('강원')) || (city==='고성' && !location.includes('강원'))) continue;
    const dates = [...(row.match(/class="list_box list_date">([\s\S]*?)<\/div>/)?.[1]||'').matchAll(/(\d{4})\.(\d{1,2})\.(\d{1,2})/g)].map(m=>iso(m[1],m[2],m[3]));
    if (!dates.length) continue;
    list.push({id:'AB'+link[2]+link[1],title,place,city,d:dates[0],e:dates.at(-1),url:'https://airping.co.kr/04match/02.php?idx='+link[1]+'&bbscode='+link[2]+'&kind=view',src:'에어핑'});
  }
  return list;
}
async function readSources() {
  const results = await Promise.allSettled([iping(),airping()]);
  const list = new Map();
  const failed: string[] = [];
  results.forEach((r,i)=>{
    if (r.status==='rejected') failed.push(['아이핑','에어핑'][i]);
    else for (const x of r.value) list.set(x.id,x);
  });
  return {checkedAt:new Date().toISOString(),failed,list:[...list.values()]};
}
let cached: Awaited<ReturnType<typeof readSources>> | undefined;
let pending: ReturnType<typeof readSources> | undefined;
Deno.serve(async req=>{
  const headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/json','Cache-Control':'no-store'};
  if (req.method!=='GET') return new Response(null,{status:405,headers});
  if (!cached || Date.now()-Date.parse(cached.checkedAt)>60000) {
    pending ??= readSources().finally(()=>{pending=undefined;});
    cached=await pending;
  }
  return new Response(JSON.stringify(cached),{status:cached.failed.length===2?503:200,headers});
});
