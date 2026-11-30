const clean = s => s.replace(/<\/?[a-z][\w:-]*(?:\s[^>]*)?\s*\/?>/gi, '').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
async function page(url, encoding='utf-8') {
  const res = await fetch(url,{signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw Error('원본 응답 오류 '+res.status);
  return new TextDecoder(encoding).decode(await res.arrayBuffer()).replace(/<!--[\s\S]*?-->/g,'');
}
const iso = (year,month,day) => [year,month.padStart(2,'0'),day.padStart(2,'0')].join('-');
export async function iping() {
  const rows = new Map();
  for (let n=1;;n++) {
    const html = await page('https://www.iping.club/?pg=competition&m=3&cPage='+n,'euc-kr');
    let matched = 0;
    for (const [tr] of html.matchAll(/<tr\b[^>]*>(?:(?!<tr\b)[\s\S])*?<\/tr>/gi)) {
      const links = [...tr.matchAll(/href=["']\/?\?id=(\d+)&pg=(CV2?)&m=3[^"']*["'][^>]*>\s*([\s\S]*?)<\/a>/gi)];
      const link = links.find(m => { const t=clean(m[3]); return t.length > 3 && !/^(접수중|접수마감|접수예정|등록마감|대회종료)$/.test(t); });
      if (!link) continue;
      const date = clean(tr).match(/(\d{2})\/(\d{1,2})\/(\d{1,2})\([가-힣]\)(?:\s*~\s*(?:(\d{2})\/)?(?:(\d{1,2})\/)?(\d{1,2})\([가-힣]\))?/);
      if (!date) continue;
      const [,y,m,d,ey,em,ed]=date;
      const label=clean(link[3]), region=label.match(/^\[([^\]]+)\]\s*/);
      const id='I'+link[1];
      rows.set(id,{id,title:label.slice(region?.[0].length||0),region:region?.[1]||'',d:iso('20'+y,m,d),e:iso('20'+(ey||y),em||m,ed||d),src:'아이핑',url:'https://www.iping.club/?id='+link[1]+'&pg='+link[2]+'&m=3'});
      matched++;
    }
    if (!matched || !html.includes('<b>'+n+'</b>&nbsp;</font>')) throw Error('아이핑 페이지 확인 실패 '+n);
    if (!html.includes("cPage="+(n+1)+"&") && !html.includes("cPage="+(n+1)+"'")) break;
  }
  return [...rows.values()];
}
export async function airping() {
  const html=await page('https://airping.co.kr/04match/01.php');
  const rows=new Map();
  for (const [,href,body] of html.matchAll(/<a href="([^"]+)" class="cal_solute_btn[^"]*">([\s\S]*?)<\/a>/g)) {
    const url=new URL(href.replace(/&amp;/g,'&'),'https://airping.co.kr/04match/');
    const idx=url.searchParams.get('idx')||url.searchParams.get('mg_idx');
    const board=url.searchParams.get('bbscode');
    const date=body.match(/data-start="(\d{4}-\d\d-\d\d)" data-end="([^"]*)"/);
    const name=body.match(/class="cal_solute_text">([\s\S]*)/);
    if (url.origin!=='https://airping.co.kr' || !/^\d+$/.test(idx||'') || !date || !name) throw Error('에어핑 일정 형식 확인 필요');
    const title=clean(name[1].replace(/<span\b[^>]*>[\s\S]*?<\/span>/g,''));
    if (!title) throw Error('에어핑 대회명 누락');
    const id=board?'AB'+board+idx:'AC'+idx;
    rows.set(id,{id,title,d:date[1],e:/^\d{4}-\d\d-\d\d$/.test(date[2])?date[2]:date[1],url:url.href,src:'에어핑'});
  }
  if (!rows.size) throw Error('에어핑 일정 목록 확인 실패');
  return [...rows.values()];
}


