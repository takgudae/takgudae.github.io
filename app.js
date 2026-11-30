// 탁구원정대 앱: 입장 코드 → 데이터 받기(기기에 저장) → 검색·판정 화면(core.js) + 요강 + 커뮤니티 + 더보기
(() => {
  const CFG = window.TW_CONFIG;
  const $ = id => document.getElementById(id);
  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const state = { code: ls.get('tw-code'), admin: ls.get('tw-admin') === '1', data: null, version: '', view: 'search', booted: false };

  async function api(action, body = {}, signal) {
    let r;
    try { r = await fetch(CFG.api, { method: 'POST', headers: { 'content-type': 'application/json', apikey: CFG.key }, body: JSON.stringify({ action, code: state.code, ...body }), signal }); }
    catch (e) { if (e.name === 'AbortError') { const x = new Error('cancelled'); x.code = 'cancelled'; throw x; } const x = new Error('network'); x.code = 'network'; throw x; }
    const j = await r.json().catch(() => ({ error: 'bad_response' }));
    if (!r.ok) { const e = new Error(j.message || j.error || String(r.status)); e.code = j.error || 'http_' + r.status; e.status = r.status; throw e; }
    return j;
  }
  const errText = e => ({ network: '인터넷 연결을 확인해 주세요.', wrong_code: '입장 코드가 맞지 않아요.', too_many: '코드를 여러 번 틀려서 잠시 막혔어요. 10분 뒤 다시 해 주세요.', admin_only: '관리자만 할 수 있어요.', empty: '빈칸을 채워 주세요.', not_found: '없는 글이에요.' }[e.code] || '잠시 뒤 다시 해 주세요. (' + (e.code || e.message) + ')');

  // ---- 기기 저장소 (IndexedDB): 체육관에서 인터넷이 약해도 검색되게 데이터를 저장 ----
  const idb = () => new Promise((res, rej) => { const q = indexedDB.open('takgu', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const idbOp = async (mode, fn) => { try { const db = await idb(); return await new Promise((res, rej) => { const tx = db.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); }); } catch (e) { return undefined; } };
  const idbGet = k => idbOp('readonly', s => s.get(k));
  const idbSet = (k, v) => idbOp('readwrite', s => s.put(v, k));
  const idbClear = () => idbOp('readwrite', s => s.clear());

  // ---- 화면 전환 ----
  function show(id) { for (const x of ['gate', 'loading', 'app']) $(x).hidden = x !== id; }
  async function logout(msg) {
    ls.del('tw-code'); ls.del('tw-admin'); await idbClear(); state.code = '';
    if (state.booted) { location.reload(); return; }
    show('gate'); $('gateMsg').textContent = msg || '';
  }

  // ---- 입장 ----
  $('gateForm').addEventListener('submit', async e => {
    e.preventDefault();
    const code = $('codeIn').value.replace(/\s+/g, '').toUpperCase(); if (!code) return;
    state.code = code; $('gateBtn').disabled = true; $('gateMsg').textContent = '확인하고 있어요…';
    try { const r = await api('hello'); state.admin = !!r.admin; ls.set('tw-code', code); ls.set('tw-admin', r.admin ? '1' : '0'); $('gateMsg').textContent = ''; await start(); }
    catch (err) { state.code = ''; $('gateMsg').textContent = errText(err); }
    finally { $('gateBtn').disabled = false; }
  });

  async function fetchData() {
    const r = await api('data');
    const res = await fetch(r.url); if (!res.ok) throw Object.assign(new Error('download'), { code: 'download' });
    const text = await res.text();
    return { version: r.version, data: JSON.parse(text) };
  }
  async function start() {
    const cached = await idbGet('data');
    if (cached && cached.data) { boot(cached); checkUpdate(cached.version); return; }
    show('loading'); $('loadMsg').textContent = '선수 데이터를 받고 있어요 (처음 한 번, 약 3MB)';
    $('retry').hidden = true;
    try { const fresh = await fetchData(); await idbSet('data', fresh); boot(fresh); }
    catch (e) { if (e.code === 'wrong_code') return logout(errText(e)); $('loadMsg').textContent = errText(e); $('retry').hidden = false; }
  }
  $('retry').addEventListener('click', start);
  async function checkUpdate(version) {
    try {
      const r = await api('data');
      if (r.version === version) return;
      const res = await fetch(r.url); if (!res.ok) return;
      await idbSet('data', { version: r.version, data: JSON.parse(await res.text()) });
      banner('새 선수 데이터를 받았어요.', '지금 적용', () => location.reload());
    } catch (e) {
      if (e.code === 'wrong_code') return logout('입장 코드가 바뀌었어요. 새 코드를 넣어 주세요.');
      if (e.code === 'network') banner('인터넷이 연결되지 않았어요. 저장해 둔 데이터로 검색해요.');
    }
  }
  function banner(text, label, fn) {
    const b = $('banner'); b.hidden = false; b.textContent = text + ' ';
    if (label) { const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn small'; btn.textContent = label; btn.addEventListener('click', fn); b.appendChild(btn); }
  }

  // ---- core.js가 쓰는 Claude 기능을 서버 함수로 연결 ----
  const toB64 = blob => new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(',')[1] || ''); rd.onerror = () => rej(rd.error); rd.readAsDataURL(blob); });
  window.claude = {
    use: async name => {
      if (name === 'sample') return {
        limits: async () => ({ images: { maxCount: 1 } }),
        json: async (_prompt, opts) => {
          const blob = Array.isArray(opts.images) ? opts.images[0] : opts.images;
          try { return (await api('ocr', { image: await toB64(blob), media_type: blob.type || 'image/jpeg' }, opts.signal)).players; }
          catch (e) {
            if (/credit balance/i.test(e.message)) e.code = 'API 잔액 부족';
            else if (/rate.?limit|429|overloaded/i.test(e.message)) e.code = 'rate_limited';
            else if (/authentication|api.?key/i.test(e.message)) e.code = 'API 키 설정 필요';
            else if (e.code === 'network') e.code = '인터넷 연결';
            throw e;
          }
        },
      };
      if (name === 'db') return {
        collection: col => col === 'feedback'
          ? { doc: id => ({ set: data => api('feedback_set', { id, data }), delete: () => api('feedback_delete', { id }) }) }
          : { doc: () => ({ set: async () => {}, delete: async () => {} }), onSnapshot() {} },
      };
      return null;
    },
  };

  function boot(pack) {
    if (state.booted) return;
    state.booted = true; state.data = pack.data; state.version = pack.version;
    window.__DATA = pack.data;
    show('app');
    const s = document.createElement('script'); s.src = 'core.js';
    s.onload = () => { document.body.classList.add('ready'); route(); };
    s.onerror = () => banner('화면을 불러오지 못했어요.', '다시 열기', () => location.reload());
    document.body.appendChild(s);
    $('nav').querySelector('[data-view="more"]').textContent = state.admin ? '관리' : '더보기';
  }

  // ---- 아래 메뉴 ----
  const VIEWS = ['search', 'rules', 'community', 'more'];
  function route() {
    const [v, arg] = location.hash.replace('#', '').split('-');
    state.view = VIEWS.includes(v) ? v : 'search';
    for (const x of VIEWS) $('view-' + x).hidden = x !== state.view;
    for (const b of $('nav').querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.view === state.view ? 'page' : 'false');
    if (state.view === 'rules') openRules();
    if (state.view === 'community') community(arg);
    if (state.view === 'more') more();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => { if (state.booted) route(); });
  $('nav').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) location.hash = b.dataset.view; });

  // ---- 요강: 저장된 글을 앱 안에서 보여 준다 ----
  function textModal(title, text) { $('modalTitle').textContent = title; $('modalText').textContent = text; $('modal').hidden = false; $('modalClose').focus(); }
  $('modalClose').addEventListener('click', () => { $('modal').hidden = true; });
  function yogangLink(href) {
    const m = String(href || '').match(/data\/yogang\/([A-Za-z0-9]+)\.txt/); if (!m) return false;
    const t = (state.data.tours || {})[m[1]];
    textModal(t ? t.t : '대회 요강', (state.data.yogang || {})[m[1]] || '이 대회의 요강 글은 저장돼 있지 않아요.');
    return true;
  }
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    const href = a.getAttribute('href');
    if (href === 'rules.html') { e.preventDefault(); location.hash = 'rules'; }
    else if (yogangLink(href)) e.preventDefault();
  });
  function openRules() {
    const f = $('rulesFrame'); if (f.dataset.ready) return;
    f.dataset.ready = '1';
    f.addEventListener('load', () => {
      const doc = f.contentDocument; if (!doc) return;
      doc.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
        const href = a.getAttribute('href');
        if (href === './') { e.preventDefault(); location.hash = 'search'; }
        else if (yogangLink(href)) e.preventDefault();
      });
    });
    f.srcdoc = state.data.rulesHtml || '<p style="font-family:sans-serif;padding:16px">요강 정리 자료가 아직 없어요.</p>';
  }

  // ---- 커뮤니티 ----
  const when = s => { const d = new Date(s); return isNaN(d) ? '' : `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const box = () => $('community');
  const myName = () => ls.get('tw-name');
  const nameField = () => `<label class="field"><span>이름 (실명)</span><input id="cName" maxlength="20" autocomplete="name" value="${h(myName())}" placeholder="예: 홍길동"></label>`;
  let cSeq = 0;
  async function community(arg) {
    const seq = ++cSeq;
    if (arg === 'new') return writeForm();
    if (arg) return postView(Number(arg), seq);
    box().innerHTML = '<div class="chead"><h2>커뮤니티</h2><a class="btn primary" href="#community-new">질문하기</a></div><p class="sub">대회, 부수, 앱에 대해 실명으로 자유롭게 물어보세요.</p><div id="plist"><p class="sub">불러오는 중…</p></div>';
    try {
      const r = await api('posts'); if (seq !== cSeq) return;
      $('plist').innerHTML = r.posts.length ? '<ul class="posts">' + r.posts.map(p => `<li><a href="#community-${p.id}"><b>${h(p.title)}</b><span>${h(p.author)} · ${when(p.created_at)} · 댓글 ${(p.comments && p.comments[0] && p.comments[0].count) || 0}</span></a></li>`).join('') + '</ul>' : '<p class="empty">아직 글이 없어요. 첫 질문을 남겨 보세요.</p>';
    } catch (e) { if (seq === cSeq) $('plist').innerHTML = `<p class="empty">${h(errText(e))}</p>`; }
  }
  function writeForm() {
    box().innerHTML = `<div class="chead"><h2>질문하기</h2><a class="btn" href="#community">목록</a></div><form id="pform" class="form">${nameField()}<label class="field"><span>제목</span><input id="cTitle" maxlength="80"></label><label class="field"><span>내용</span><textarea id="cBody" rows="7" maxlength="4000"></textarea></label><p class="sub">실명으로 올라가요. 다른 사람의 연락처나 개인정보는 적지 마세요.</p><button class="btn primary big" type="submit">올리기</button><p class="msg" id="cMsg" role="status"></p></form>`;
    $('pform').addEventListener('submit', async e => {
      e.preventDefault();
      const author = $('cName').value.trim(), title = $('cTitle').value.trim(), body = $('cBody').value.trim();
      if (author.length < 2 || !title || !body) { $('cMsg').textContent = '이름(2글자 이상), 제목, 내용을 모두 적어 주세요.'; return; }
      const btn = e.target.querySelector('button'); btn.disabled = true; $('cMsg').textContent = '올리는 중…';
      try { const r = await api('post_create', { author, title, body }); ls.set('tw-name', author); location.hash = 'community-' + r.id; }
      catch (err) { btn.disabled = false; $('cMsg').textContent = errText(err); }
    });
  }
  const delBtn = (action, id) => state.admin ? `<button type="button" class="btn small" data-del="${action}" data-id="${id}">삭제</button>` : '';
  async function postView(id, seq) {
    box().innerHTML = '<div class="chead"><a class="btn" href="#community">목록</a></div><p class="sub">불러오는 중…</p>';
    try {
      const { post, comments } = await api('post', { id }); if (seq !== cSeq) return;
      box().innerHTML = `<div class="chead"><a class="btn" href="#community">목록</a>${delBtn('post_delete', post.id)}</div><article class="post"><h2>${h(post.title)}</h2><p class="by">${h(post.author)} · ${when(post.created_at)}</p><p class="body">${h(post.body)}</p></article><h3>댓글 ${comments.length}</h3><ul class="comments">${comments.map(c => `<li><p class="by">${h(c.author)} · ${when(c.created_at)} ${delBtn('comment_delete', c.id)}</p><p class="body">${h(c.body)}</p></li>`).join('')}</ul><form id="rform" class="form">${nameField()}<label class="field"><span>댓글</span><textarea id="cBody" rows="3" maxlength="2000"></textarea></label><button class="btn primary big" type="submit">댓글 올리기</button><p class="msg" id="cMsg" role="status"></p></form>`;
      $('rform').addEventListener('submit', async e => {
        e.preventDefault();
        const author = $('cName').value.trim(), body = $('cBody').value.trim();
        if (author.length < 2 || !body) { $('cMsg').textContent = '이름(2글자 이상)과 댓글을 적어 주세요.'; return; }
        const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
        try { await api('comment_create', { post_id: post.id, author, body }); ls.set('tw-name', author); postView(post.id, ++cSeq); }
        catch (err) { btn.disabled = false; $('cMsg').textContent = errText(err); }
      });
    } catch (e) { if (seq === cSeq) box().innerHTML = `<div class="chead"><a class="btn" href="#community">목록</a></div><p class="empty">${h(errText(e))}</p>`; }
  }
  $('community').addEventListener('click', async e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 삭제?'; return; }
    b.disabled = true;
    try { await api(b.dataset.del, { id: Number(b.dataset.id) }); if (b.dataset.del === 'post_delete') location.hash = 'community'; else community(location.hash.split('-')[1]); }
    catch (err) { b.disabled = false; b.textContent = errText(err); }
  });

  // ---- 더보기 / 관리 ----
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; const b = $('installBtn'); if (b) b.hidden = false; });
  function more() {
    const d = state.data.summary && state.data.summary.generatedAt;
    $('more').innerHTML = `<h2>${state.admin ? '관리' : '더보기'}</h2>
      <section class="card2"><h3>홈 화면에 설치</h3><p class="sub">설치하면 아이콘을 눌러 바로 열 수 있어요.<br>안드로이드(크롬·삼성 인터넷): 메뉴 → "홈 화면에 추가"<br>아이폰(사파리): 공유 버튼 → "홈 화면에 추가"</p><button type="button" class="btn primary" id="installBtn" ${installEvt ? '' : 'hidden'}>앱 설치</button></section>
      ${state.admin ? `<section class="card2"><h3>접수 명단 검사</h3><p class="sub">타그로코리아 대회 페이지나 신청자 명단 링크를 넣으면 강원 선수의 신청 부수를 검사해요.</p>
        <form id="lform" class="form"><label class="field"><span>대회 링크</span><input id="lUrl" inputmode="url" placeholder="https://tagrokorea.co.kr/bbs/board.php?bo_table=gamecup&wr_id=..."></label>
        <label class="field"><span>여자 환산 (남자·혼성부)</span><select id="lFem"><option value="0">없음</option><option value="1">+1</option><option value="2">+2</option><option value="3" selected>+3</option></select></label>
        <label class="check"><input type="checkbox" id="lOpen" checked> 선~3부는 오픈부수라 참고만</label>
        <button class="btn primary big" type="submit">검사하기</button><p class="msg" id="lMsg" role="status"></p></form><div id="lOut"></div></section>
      <section class="card2"><h3>판정 정확도</h3><button type="button" class="btn" id="accBtn">기록 불러오기</button><div id="accOut"></div></section>` : ''}
      <section class="card2"><h3>데이터</h3><p class="sub">선수 데이터 기준: ${h(d ? String(d).slice(0, 10) : '알 수 없음')} · 대회 ${Object.keys(state.data.tours || {}).length}건 · 판정은 참고용이고 최종 판단은 대회 운영진이 해요.</p>
      <button type="button" class="btn" id="outBtn">이 기기에서 나가기 (저장 데이터 삭제)</button></section>`;
    $('installBtn').addEventListener('click', async () => { if (installEvt) { installEvt.prompt(); installEvt = null; $('installBtn').hidden = true; } });
    $('outBtn').addEventListener('click', e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '한 번 더 누르면 나가요'; return; } logout(); });
    if (state.admin) { $('lform').addEventListener('submit', checkList); $('accBtn').addEventListener('click', accuracy); }
  }

  // 접수 명단 검사: 타그로 신청자 표를 읽어 core.js의 같은 판정 규칙을 적용. 결과는 저장하지 않는다
  async function checkList(e) {
    e.preventDefault();
    const url = $('lUrl').value.trim(), msg = $('lMsg'), out = $('lOut');
    if (!url) { msg.textContent = '대회 링크를 넣어 주세요.'; return; }
    msg.textContent = '명단을 가져오고 있어요…'; out.innerHTML = '';
    let r;
    try { r = await api('tagro', { url }); } catch (err) { msg.textContent = err.code === 'bad_url' ? '타그로코리아 대회 링크만 검사할 수 있어요.' : errText(err); return; }
    const doc = new DOMParser().parseFromString(r.html, 'text/html');
    const byKey = new Map(); let lines = 0;
    for (const tr of doc.querySelectorAll('tr')) {
      const td = [...tr.querySelectorAll('td')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
      if (td.length < 3 || !/^\d+$/.test(td[0])) continue;
      for (const x of td[2].split(',')) { const m = x.trim().match(/^([가-힣]{2,4})\s*\(([^)]*)\)$/); if (!m) continue; lines++; const k = m[1] + '|' + td[1]; if (!byKey.has(k)) byKey.set(k, { name: m[1], org: td[1], raws: [] }); if (!byKey.get(k).raws.includes(m[2].trim())) byKey.get(k).raws.push(m[2].trim()); }
    }
    if (!lines) { msg.textContent = '명단에서 선수를 찾지 못했어요. 아직 명단이 공개되지 않았을 수 있어요.'; return; }
    const GW = /강원|춘천|원주|강릉|동해|태백|속초|삼척|홍천|횡성|영월|평창|정선|철원|화천|양구|인제|양양|고성/;
    const fem = Number($('lFem').value), openLow = $('lOpen').checked;
    const rows = []; const nameOnly = []; let none = 0;
    for (const p of byKey.values()) {
      const cands = findCands(p.name); if (!cands.length) { none++; continue; }
      const ch = choose(cands, p.org), gw = GW.test(p.org);
      if (!ch.confirmed && !gw) { nameOnly.push(p); continue; }
      const c = cands[ch.i !== null ? ch.i : 0];
      const divs = p.raws.map(x => parseDiv(x)).filter(x => x !== null), worst = divs.length ? Math.max(...divs) : null;
      const rule = openLow && worst !== null && worst <= 3 ? { basis: 'open', fem: [], group: '' } : { basis: 'local', fem: fem ? [fem] : [], group: 'mix' };
      rows.push({ p, c, ch, res: judge(c, worst, ch.confirmed, Date.now(), rule) });
    }
    const ORDER = ['unfit', 'bad', 'check', 'nodiv', 'ok', 'unknown', 'ref'];
    rows.sort((a, b) => ORDER.indexOf(a.res.v) - ORDER.indexOf(b.res.v) || a.p.org.localeCompare(b.p.org, 'ko'));
    const count = k => rows.filter(x => x.res.v === k).length;
    msg.textContent = '';
    out.innerHTML = `<p class="sum"><b>${h(r.title || '대회')}</b><br>신청 ${byKey.size}명 · 강원 기록 있는 선수 ${rows.length}명 · 부적합 의심 ${count('bad') + count('unfit')} · 확인 필요 ${count('check')} · 문제 안 보임 ${count('ok')} · 강원 기록 없음 ${none} · 이름만 같음 ${nameOnly.length}</p>` +
      rows.map(({ p, c, res }) => `<div class="verdict v-${res.v}"><div class="vhead"><span class="badge v-${res.v}">${h(VLABEL[res.v])}</span><b>${h(p.name)}</b><small>${h(p.org)} · 신청 ${h(p.raws.join('·'))}${c.reg ? ' · 협회 ' + h(c.reg.region + ' ' + dv(c.reg.div)) : ''}</small></div><ul>${(p.raws.length > 1 ? ['같은 소속에 이 이름이 여러 부수로 있어요. 두 사람인지 확인하세요'] : []).concat(res.why).map(w => `<li>${h(w)}</li>`).join('')}</ul></div>`).join('') +
      '<p class="sub">강원 자료만으로 본 참고 결과예요. 저장되지 않아요.</p>';
  }
  async function accuracy() {
    const out = $('accOut'); out.innerHTML = '<p class="sub">불러오는 중…</p>';
    try {
      const { feedback } = await api('feedback_list');
      const L = feedback.map(x => x.data || {}), ok = L.filter(d => d.mark === 'ok').length, ng = L.filter(d => d.mark === 'ng'), n = ok + ng.length;
      const why = { name: '이름 잘못 읽음', div: '부수 잘못 읽음', person: '다른 사람', rule: '판정이 틀림' };
      out.innerHTML = n ? `<p class="sum">기록 ${n}건 · 맞음 ${ok} (${Math.round(ok / n * 100)}%) · 틀림 ${ng.length}<br>${Object.entries(why).map(([k, v]) => `${v} ${ng.filter(d => d.reason === k).length}`).join(' · ')}</p><ul class="posts">${ng.slice(0, 50).map(d => `<li class="plain"><b>${h(d.name)}</b><span>${h(why[d.reason] || '이유 없음')} · ${h(d.why || '')}</span></li>`).join('')}</ul>` : '<p class="empty">아직 기록이 없어요.</p>';
    } catch (e) { out.innerHTML = `<p class="empty">${h(errText(e))}</p>`; }
  }

  // ---- 시작 ----
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (/KAKAOTALK/i.test(navigator.userAgent || '')) $('kakao').hidden = false;
  if (state.code) start(); else show('gate');
})();
