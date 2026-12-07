// 운영진이 아닌 사람의 선수 검색 (core.js 대신 불러온다). 판정과 의심 표시는 자료에도 화면에도 없다.
// 가입 전 자료(DATA.rates === false)에는 승률 숫자가 없다.
const DATA = window.__DATA;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 대회일정 화면(app.js)이 쓰는 목록. 판정할 대회 선택은 없다.
function tourChoices() { return Object.entries(DATA.tours).sort((a, b) => String(b[1].d).localeCompare(String(a[1].d))); }
function renderTour() {}
// app.js가 기대하는 나머지 이름 (판정 기능은 회원에게 없다)
const tournamentDay = (time = Date.now()) => new Date(time + 9 * 3600000).toISOString().slice(0, 10);
const photoSel = { t: '', g: '', d: '' };
const curRule = () => null;
const dv = d => (d === 0 ? '선수' : d === null || d === undefined ? '–' : d + '부');

function perfBlock(p) {
  if (DATA.rates === false && p.hasStats) return window.TW_CONFIG.auth === 'phone'
    ? '<div class="perf lock"><p>본선 승률은 가입하면 볼 수 있어요.</p><button type="button" class="btn primary big" data-join>가입하고 승률 보기</button></div>'
    : '<div class="perf lock"><p>본선 승률은 가입 후 볼 수 있게 준비하고 있어요.</p></div>';
  return finalsRate(p);
}
const historyRows = p => p.t.filter(r => !/^예선/.test(r[2]));
function historyList(p) {
  return '<ul class="tlm">' + historyRows(p).map(([id, div, result, prize, event]) => {
    const t = DATA.tours[id] || {};
    return `<li><div class="d1"><span class="dv">${esc(dv(div))}</span><span class="${prize ? 'rk' : 'mx'}">${esc(result)}</span><span class="dt num">${esc((t.d || '').slice(2).replace(/-/g, '.'))}</span></div><div class="d2">${t.u ? `<a href="${esc(t.u)}" target="_blank" rel="noopener">${esc(t.t)}</a>` : esc(t.t)}</div>${event ? `<div class="d3"><span class="mx">${esc(event)}</span></div>` : ''}</li>`;
  }).join('') + '</ul>';
}
// 협회 등록부수: 자료에 협회 정보가 실려 있을 때만 보인다 (없는 자료에서 '미등록'으로 잘못 보이지 않게)
const kv = (label, val, cls = '') => `<span class="kv ${cls}"><small>${esc(label)}</small><b>${esc(val)}</b></span>`;
const HAS_REG = Array.isArray(DATA.regOnly) || DATA.people.some(p => 'r' in p || 'ra' in p);
const regKv = p => !HAS_REG ? '' : p.ra ? kv('협회', `같은 이름 ${p.ra}명`) : p.r ? kv('협회 ' + p.r[0], dv(p.r[1]), 'reg') : kv('협회', '미등록');
function memberCard(p) {
  const i = DATA.people.indexOf(p);
  const kvs = regKv(p) + (p.div !== null && p.div !== undefined ? kv('최근 지역부수', dv(p.div)) : '');
  return `<div class="card"><div class="who"><b>${esc(p.n)}</b><span class="orgs">${esc(p.o.join(' · ') || '소속 기록 없음')}</span></div>
    ${kvs ? `<div class="kvs">${kvs}</div>` : ''}
    ${perfBlock(p)}
    <label class="toggle hist"><input type="checkbox" data-mhist="${i}"><span>대회 기록 보기 (${historyRows(p).length}건)</span></label>
    <div class="histbox" id="m${i}" hidden></div>
    <button type="button" class="btn quiet hide-btn" data-hide="${i}">본인 성적 숨기기 요청</button></div>`;
}
function runSearch() {
  const q = document.getElementById('q').value.replace(/\s+/g, ''), out = document.getElementById('searchOut');
  if (q.length < 2) { out.innerHTML = q ? '<p class="empty">이름을 두 글자 이상 적어 주세요.</p>' : ''; return; }
  const result = searchPlayerGroups(DATA.people, DATA.tours, q, memberCard, 12);
  // 대회 기록은 없고 협회 명단에만 있는 선수
  const regOnly = (DATA.regOnly || []).filter(x => x.n.includes(q)).slice(0, Math.max(0, 12 - result.count))
    .map(x => `<div class="card"><div class="who"><b>${esc(x.n)}</b><span class="orgs">대회 기록 없음</span></div><div class="kvs">${x.r.map(r => kv('협회 ' + r[0], dv(r[1]), 'reg')).join('')}</div></div>`).join('');
  out.innerHTML = (result.html + regOnly) || '<p class="empty">대회 기록과 협회 명단 모두에서 찾지 못했어요.</p>';
}
(() => {
  document.getElementById('photoBox')?.remove();
  const title = document.querySelector('.court-hero h2'); if (title) title.textContent = '선수 검색';
  const nav = document.querySelector('#nav [data-view="search"] span'); if (nav) nav.textContent = '검색';
  let timer;
  document.getElementById('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runSearch, 200); });
  try { const last = sessionStorage.getItem('tw-q'); sessionStorage.removeItem('tw-q'); if (last) { document.getElementById('q').value = last; runSearch(); } } catch (e) {}
  document.addEventListener('change', e => {
    const i = e.target?.dataset?.mhist; if (i === undefined) return;
    const box = document.getElementById('m' + i), p = DATA.people[Number(i)];
    box.hidden = !e.target.checked;
    e.target.nextElementSibling.textContent = e.target.checked ? '대회 기록 닫기' : `대회 기록 보기 (${historyRows(p).length}건)`;
    if (e.target.checked && !box.innerHTML) box.innerHTML = historyList(p);
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-hide]'); if (!b) return;
    const next = b.nextElementSibling; if (next) { next.hidden = !next.hidden; return; }
    b.insertAdjacentHTML('afterend', `<form class="wrong-form hide-form" data-i="${esc(b.dataset.hide)}"><label>본인 확인에 필요한 내용<textarea rows="3" maxlength="500" placeholder="예: 본인이에요. 성적을 숨겨 주세요."></textarea></label><p class="sub">운영자만 읽어요. 확인 뒤 다음 자료 갱신부터 보이지 않아요. 전화번호는 적지 마세요.</p><button type="submit" class="btn primary big">요청 보내기</button><p class="msg" role="status"></p></form>`);
    b.nextElementSibling.querySelector('textarea').focus();
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('.hide-form'); if (!f) return;
    e.preventDefault();
    const p = DATA.people[Number(f.dataset.i)], body = f.querySelector('textarea').value.trim(), msg = f.querySelector('[role=status]'), btn = f.querySelector('button');
    if (!body) { msg.textContent = '내용을 적어 주세요.'; return; }
    btn.disabled = true; msg.textContent = '보내는 중…';
    try { await window.twApi('hide_create', { person_name: p.n, club: p.o[0] || '', body }); f.innerHTML = '<p class="msg" role="status">요청을 보냈어요.</p>'; }
    catch (err) { btn.disabled = false; msg.textContent = window.twErr(err); }
  });
})();
