import {readFile, writeFile, rename} from 'node:fs/promises';

const output = new URL('../mytt-ttplay.json', import.meta.url);
const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const names = ['마이티티', '뉴티티플레이'];
const dates = text => text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
const clean = html => html.replace(/<!--[\s\S]*?-->|<[^>]*>/g, ' ')
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#39;|&apos;/gi, "'")
  .replace(/&quot;/gi, '"').replace(/\s+/g, ' ').trim();

async function request(url, options = {}) {
  const response = await fetch(url, {...options, signal: AbortSignal.timeout(20_000)});
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response;
}

async function mytt() {
  const url = 'https://mytt.kr/ttc/contest_list.xhtml';
  const response = await request(url);
  const cookie = response.headers.getSetCookie().map(s => s.split(';')[0]).join('; ');
  let html = await response.text();
  const pagination = html.match(/paginator:\{[^}]*\brows:(\d+),rowCount:(\d+)/);
  let viewState = html.match(/name="javax.faces.ViewState"[^>]*value="([^"]+)"/)?.[1];
  if (!pagination || !viewState) throw Error('대회 목록 페이지 형식 변경');
  const size = Number(pagination[1]), total = Number(pagination[2]);
  if (size < 1 || total < 1) throw Error('빈 대회 목록');
  const table = 'mainForm:contestTable', list = [];
  for (let offset = 0; offset < total; offset += size) {
    if (offset) {
      // Submit the public table's own next-page control using its anonymous session.
      const body = new URLSearchParams({
        'javax.faces.partial.ajax':'true', 'javax.faces.source':table,
        'javax.faces.partial.execute':table, 'javax.faces.partial.render':table,
        [table]:table, [table+'_pagination']:'true', [table+'_first']:String(offset),
        [table+'_rows']:String(size), [table+'_encodeFeature']:'true',
        mainForm:'mainForm', 'javax.faces.ViewState':viewState
      });
      const xml = await (await request(url, {method:'POST', headers:{'Faces-Request':'partial/ajax', Cookie:cookie}, body})).text();
      html = xml.match(/<update id="mainForm:contestTable"><!\[CDATA\[([\s\S]*?)\]\]>/)?.[1] ?? '';
      viewState = xml.match(/<update id="[^"]*javax.faces.ViewState[^"]*"><!\[CDATA\[([^\]]+)/)?.[1] ?? viewState;
    }
    const rows = [...html.matchAll(/<tr data-ri="(\d+)"[^>]*>([\s\S]*?)<\/tr>/g)];
    if (rows.length !== Math.min(size, total - offset) || Number(rows[0][1]) !== offset) throw Error('대회 목록 페이지 누락');
    for (const [, , row] of rows) {
      const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
      const link = cells[1]?.match(/href="\/c(\d+)(?:;[^"]*)?"/);
      const [d, e=d] = dates(clean(cells[2] || ''));
      const title = clean(cells[1] || '');
      if (!link || !title || !d || !cells[4]) throw Error('대회 상세 링크 또는 필드 누락');
      if (e < today || /테스트|테스팅/.test(title)) continue;
      list.push({id:'MYTT'+link[1], title, d, e, place:clean(cells[4]), src:names[0], url:'https://mytt.kr/c'+link[1]});
    }
  }
  return list;
}

async function newttplay() {
  const board = 'https://www.newttplay.co.kr/bbs/board.php?bo_table=gamecup';
  const list = new Map();
  let end = 1;
  for (let i = 1; i <= end; i++) {
    const html = (await (await request(board+'&page='+i)).text()).replace(/<!--[\s\S]*?-->/g, '');
    const pager = html.match(/<nav class="pg_wrap">([\s\S]*?)<\/nav>/)?.[1];
    if (!pager || !pager.includes('class="pg_current">'+i+'<')) throw Error('대회 목록 페이지 누락');
    for (const [, n] of pager.matchAll(/(?:&amp;|&)page=(\d+)"/g)) end = Math.max(end, Number(n));
    const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].filter(m => m[1].includes('class="td_subject"'));
    if (!rows.length) throw Error('빈 대회 목록');
    for (const [, row] of rows) {
      const link = row.match(/<a\s+href="[^"]*bo_table=gamecup&amp;wr_id=(\d+)[^"]*"[^>]*class="list_a"[^>]*>([\s\S]*?)<\/a>/);
      const fields = row.match(/<td class="entry_late_td"[^>]*>([^<]*)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/);
      const [d, e=d] = dates(fields?.[1] || '');
      if (!link || !d || !clean(link[2])) throw Error('대회 상세 링크 또는 필드 누락');
      const title = clean(link[2]);
      if (e < today || /테스트|테스팅/.test(title)) continue;
      const venue = clean(fields[2]), parts = venue.match(/^([^\s(]+)\s*\((.*)\)$/);
      const id = 'NTT'+link[1];
      list.set(id, {id, title, d, e, place:parts?.[2] || venue, region:parts?.[1] || '', src:names[1], url:board+'&wr_id='+link[1]});
    }
  }
  return [...list.values()];
}

const results = await Promise.allSettled([mytt(), newttplay()]);
for (const [i, result] of results.entries()) {
  console.log(names[i], result.status === 'fulfilled' ? result.value.length+'건' :
    [String(result.reason), result.reason?.cause?.code].filter(Boolean).join(' '));
}
// Publish only complete batches. On failure the last verified snapshot is untouched.
if (results.some(r => r.status === 'rejected')) process.exitCode = 1;
else {
  const previous = await readFile(output, 'utf8').catch(err => {if (err.code !== 'ENOENT') throw err; return 'null';});
  const previousList = JSON.parse(previous)?.list || [];
  const events = new Map(previousList.filter(x => x.e < today).map(x => [x.id, x]));
  for (const row of results.flatMap(r => r.value)) events.set(row.id, row);
  const list = [...events.values()].sort((a,b) => a.d.localeCompare(b.d) || a.id.localeCompare(b.id));
  if (!previousList.length || JSON.stringify(previousList) !== JSON.stringify(list)) {
    const temporary = new URL(output.href+'.tmp');
    await writeFile(temporary, JSON.stringify({checkedAt:new Date().toISOString(), list}, null, 2)+'\n');
    await rename(temporary, output);
  }
}
