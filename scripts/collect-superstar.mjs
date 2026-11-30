import { readFile, rename, writeFile } from 'node:fs/promises';

const base = 'https://www.superstar.kr/open/';
const src = '슈퍼스타탁구';
const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const start = new Date(today + 'T00:00:00Z');
const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 0)).toISOString().slice(0, 10);
const output = new URL('../additional-schedule.json', import.meta.url);
const temp = new URL(output.href + '.' + process.pid + '.tmp');
const notices = new Map();
const events = new Map();
const pad = n => String(n).padStart(2, '0');
const dayKey = (year, month, day) => year + '-' + pad(month) + '-' + pad(day);
const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

async function page(url) {
  const r = await fetch(url, {signal: AbortSignal.timeout(25000)});
  if (!r.ok) throw Error(src + ' HTTP ' + r.status);
  return r.text();
}

function noticeUrl(seq) {
  return base + 'Do.jsp?urlSeq=402&ldf=D&boardId=open&seq=' + encodeURIComponent(seq);
}

async function readNotice(seq) {
  if (notices.has(seq)) return notices.get(seq);
  const html = await page(noticeUrl(seq));
  const field = label => clean(html.match(new RegExp(label + '\\s*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>'))?.[1] || '');
  const title = field('제목'), published = field('작성일').replaceAll('.', '-');
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(published)) throw Error(src + ' 요강 형식 변경 ' + seq);
  const body = clean(html.split(/조회수\s*<\/td>/).at(-1));
  const data = {title, published, body};
  notices.set(seq, data);
  return data;
}

function dateInTitle(title) {
  const match = title.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  return match && {m: Number(match[1]), d: Number(match[2])};
}

for (let offset = 0; offset < 3; offset++) {
  const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, 1));
  const year = monthStart.getUTCFullYear(), month = monthStart.getUTCMonth() + 1;
  const calendar = base + 'homepage/race_notice/CurMonth.jsp?year=' + year + '&month=' + month;
  const html = await page(calendar);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (!html.includes('var year = ' + year + ';') || !html.includes('var month = ' + month + ';') ||
      !html.includes('id="day_' + lastDay + '"')) throw Error(src + ' 달력 응답 확인 필요 ' + calendar);
  for (const [call] of html.matchAll(/^\s*addText\([^\n]+/gm)) {
    // Read quoted data only. Never execute remote scripts.
    const fields = [...call.matchAll(/'((?:\\.|[^'\\])*)'/g)].map(m => m[1].replace(/\\(['"\\])/g, '$1'));
    if (fields.length !== 6) throw Error(src + ' 달력 항목 형식 변경');
    const [day, name, type, target, raceSeq] = fields;
    if (!/^\d+$/.test(day) || Number(day) < 1 || Number(day) > lastDay || !/^\d+$/.test(raceSeq) || !clean(name)) {
      throw Error(src + ' 달력 필드 확인 필요');
    }
    const date = dayKey(year, month, day);
    if (date < today) continue;
    let url = calendar + '#day_' + Number(day);
    if (type === 'in' && /^-?\d+(?:\.\d+)?$/.test(target)) {
      const notice = await readNotice(target);
      // A recurring league can reuse a previous week's notice. In that case the dated calendar is authoritative.
      if (clean(name) === notice.title) url = noticeUrl(target);
    } else if (type === 'text' && /^\d+$/.test(target)) {
      url = base + 'Do.jsp?urlSeq=32&ldf=D&seq=' + target;
    }
    const id = 'SS' + raceSeq;
    const existing = events.get(id);
    if (existing && existing.title === clean(name)) existing.e = date;
    else if (existing) throw Error(src + ' 대회 식별자 충돌 ' + id);
    else events.set(id, {id, title: clean(name), d: date, e: date, url, src});
  }
}

// The board also carries organiser announcements that are absent from the calendar.
// Require the month/day in both title and article and a nearby publication date to resolve the year.
const board = await page(base + 'community/summernote/List.jsp?boardId=open&urlSeq=402');
const links = [...board.matchAll(/<a\s+href="Do\.jsp\?urlSeq=402(?:&amp;|&)ldf=D(?:&amp;|&)boardId=open(?:&amp;|&)seq=(-?\d+(?:\.\d+)?)[^"]*">([\s\S]*?)<\/a>/g)];
if (!links.length) throw Error(src + ' 요강 게시판 응답 확인 필요');
for (const [, seq, titleHtml] of links) {
  const title = clean(titleHtml);
  const md = dateInTitle(title);
  if (!md) continue;
  const dates = [start.getUTCFullYear(), start.getUTCFullYear() + 1].map(year => dayKey(year, md.m, md.d));
  const date = dates.find(d => d >= today && d <= end);
  if (!date || [...events.values()].some(x => x.d === date && (x.title === title || x.url === noticeUrl(seq)))) continue;
  const note = await readNotice(seq);
  const age = (Date.parse(date) - Date.parse(note.published)) / 86400000;
  if (age < 0 || age > 120 || note.title !== title || !new RegExp(md.m + '\\s*월\\s*0?' + md.d + '\\s*일').test(note.body)) continue;
  const id = 'SSN' + seq;
  events.set(id, {id, title, d: date, e: date, url: noticeUrl(seq), src});
}
const previous = JSON.parse(await readFile(output, 'utf8').catch(err => {if (err.code === 'ENOENT') return 'null'; throw err;}));
for (const event of previous?.list || []) {
  if ((event.e || event.d) < today && !events.has(event.id)) events.set(event.id, event);
}
const list = [...events.values()].sort((a, b) => a.d.localeCompare(b.d) || a.id.localeCompare(b.id));
if (JSON.stringify(previous?.list) !== JSON.stringify(list)) {
  await writeFile(temp, JSON.stringify({checkedAt: new Date().toISOString(), list}) + '\n');
  await rename(temp, output);
}
console.log(src, today, end, list.length + '건');
