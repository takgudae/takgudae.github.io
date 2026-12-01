// 탁구원정대 앱: 데이터 받기(기기에 저장) → 검색·판정 화면(core.js) + 요강 + 커뮤니티 + 더보기
(() => {
  const CFG = window.TW_CONFIG;
  const $ = id => document.getElementById(id);
  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const state = { code: ls.get('tw-code'), admin: ls.get('tw-admin') === '1', token: ls.get('tw-token'), member: false, data: null, version: '', view: 'search', booted: false };

  async function api(action, body = {}, signal, retried) {
    let r;
    try { r = await fetch(CFG.api, { method: 'POST', headers: { 'content-type': 'application/json', apikey: CFG.key }, body: JSON.stringify({ action, code: state.code || undefined, token: state.token || undefined, ...body }), signal }); }
    catch (e) { if (e.name === 'AbortError') { const x = new Error('cancelled'); x.code = 'cancelled'; throw x; } const x = new Error('network'); x.code = 'network'; throw x; }
    const j = await r.json().catch(() => ({ error: 'bad_response' }));
    if (!r.ok && j.error === 'session_expired' && state.token && !retried) {
      const renewed = await refreshSession();
      if (renewed) return api(action, body, signal, true);
      if (renewed === false) logout('다시 로그인해 주세요.');
    }
    if (!r.ok) { const e = new Error(j.message || j.error || String(r.status)); e.code = j.error || 'http_' + r.status; e.status = r.status; throw e; }
    return j;
  }
  const errText = e => ({ network: '인터넷 연결을 확인해 주세요.', wrong_code: '코드가 맞지 않아요.', download: '선수 자료를 받지 못했어요. 다시 해 보기를 눌러 주세요.', too_many: '코드를 여러 번 틀려서 잠시 막혔어요. 10분 뒤 다시 해 주세요.', admin_only: '관리자만 할 수 있어요.', empty: '빈칸을 채워 주세요.', not_found: '없는 글이에요.', join_required: '가입을 마쳐 주세요.', login_required: '가입이 필요해요.', staff_only: '승인된 운영진만 할 수 있어요.', blocked: '이용이 제한된 계정이에요.', agree_required: '개인정보 동의가 필요해요.', session_expired: '다시 로그인해 주세요.', otp_expired: '인증번호가 맞지 않거나 시간이 지났어요.', over_sms_send_rate_limit: '문자를 너무 자주 요청했어요. 잠시 뒤 다시 해 주세요.', sms_send_failed: '문자를 보내지 못했어요. 잠시 뒤 다시 해 주세요.', secret: '비밀글이에요.', wrong_pw: '비밀번호가 맞지 않아요.', pw_locked: '비밀번호를 여러 번 틀려서 잠시 막혔어요. 나중에 다시 해 주세요.', bad_pw: '글 비밀번호는 숫자 4자리예요.', reserved_name: '그 별명은 쓸 수 없어요.', slow_down: '짧은 시간에 너무 많이 올렸어요. 잠시 뒤 다시 해 주세요.' }[e.code] || '잠시 뒤 다시 해 주세요. (' + (e.code || e.message) + ')');

  // ---- 기기 저장소 (IndexedDB): 체육관에서 인터넷이 약해도 검색되게 데이터를 저장 ----
  const idb = () => new Promise((res, rej) => { const q = indexedDB.open('takgu', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const idbOp = async (mode, fn) => { try { const db = await idb(); return await new Promise((res, rej) => { const tx = db.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); }); } catch (e) { return undefined; } };
  const idbGet = k => idbOp('readonly', s => s.get(k));
  const idbSet = (k, v) => idbOp('readwrite', s => s.put(v, k));
  const idbClear = () => idbOp('readwrite', s => s.clear());

  // ---- 화면 전환 ----
  function show(id) { for (const x of ['gate', 'loading', 'app']) $(x).hidden = x !== id; }
  async function logout(msg) {
    for (const k of ['tw-code', 'tw-admin', 'tw-token', 'tw-refresh', 'tw-staff', 'tw-nick-account']) ls.del(k);
    await idbClear(); state.code = ''; state.token = '';
    if (msg) ls.set('tw-notice', msg);
    location.reload();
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

  // 선수 자료를 받다가 중간에 멈추는 일이 있어, 8초 동안 새 조각이 안 오면 끊는다 (아주 느려도 60초까지)
  async function download(url) {
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 60000);
    let timer;
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), 8000); };
    try {
      wait();
      const res = await fetch(url, { signal: stop.signal });
      if (!res.ok) throw new Error('status');
      if (!res.body) return await res.text();
      const reader = res.body.getReader(), parts = [];
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); wait(); }
      return await new Blob(parts).text();
    } finally { clearTimeout(timer); clearTimeout(limit); }
  }
  async function fetchData(first) {
    for (let i = 1; ; i++) {
      const r = (i === 1 && first) || await api('data'); // 다시 받을 때는 새 주소를 받는다
      try { return { version: r.version, data: JSON.parse(await download(r.url)) }; }
      catch (e) {
        if (i >= 5) throw Object.assign(new Error('download'), { code: 'download' });
        $('loadMsg').textContent = `연결이 느려 다시 받고 있어요 (${i + 1}번째)`;
      }
    }
  }
  async function start() {
    let cached = await idbGet('data');
    const wantMember = !state.code && ls.get('tw-staff') !== '1';
    if (cached && cached.data && (cached.data.kind === 'member') !== wantMember) cached = null; // 권한이 바뀌면 새로 받는다
    if (cached && cached.data) { boot(cached); checkUpdate(cached.version); return; }
    show('loading'); $('loadMsg').textContent = '선수 데이터를 받고 있어요 (처음 한 번, 약 3MB)';
    $('retry').hidden = true;
    try { const fresh = await fetchData(); await idbSet('data', fresh); boot(fresh); }
    catch (e) {
      if (['wrong_code', 'session_expired', 'blocked'].includes(e.code) && (state.code || state.token)) return logout(errText(e));
      $('loadMsg').textContent = errText(e); $('retry').hidden = false;
    }
  }
  $('retry').addEventListener('click', start);
  async function checkUpdate(version) {
    try {
      const r = await api('data');
      if (r.version === version) return;
      await idbSet('data', await fetchData(r));
      banner('새 선수 데이터를 받았어요.', '지금 적용', () => location.reload());
    } catch (e) {
      if (e.code === 'wrong_code' && state.code) return logout('운영 코드가 바뀌었어요. 더보기에서 다시 로그인해 주세요.');
      if (['session_expired', 'blocked'].includes(e.code)) return logout(errText(e));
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

  // ---- 이의 신청: 운영자가 내리기로 한 표시는 보이지 않게 한다 ----
  const personKey = p => String(p.k || p.n); // 동명이인만 k가 있고, 나머지는 이름이 곧 구별값
  const flagKey = f => f[0] + '|' + String(f[1]).replace(/\s+/g, ' ').trim().slice(0, 400);
  function applyCleared(data, list) {
    const map = new Map();
    for (const c of list || []) {
      const set = map.get(c.person_key) || new Set();
      for (const f of c.flags || []) set.add(flagKey(f));
      map.set(c.person_key, set);
    }
    for (const p of data.people) {
      if (!p.f0) { if (!map.has(personKey(p))) continue; p.f0 = p.f; } // 원래 표시는 남겨 두어 되돌릴 수 있게
      const set = map.get(personKey(p));
      p.f = set ? p.f0.filter(f => !set.has(flagKey(f))) : p.f0;
    }
  }
  const savedCleared = () => { try { return JSON.parse(ls.get('tw-cleared') || '[]'); } catch (e) { return []; } };
  async function syncCleared() {
    try {
      const { cleared } = await api('dispute_cleared');
      const next = JSON.stringify(cleared);
      if (next === (ls.get('tw-cleared') || '[]')) return;
      ls.set('tw-cleared', next); applyCleared(state.data, cleared);
      if ($('q').value) runSearch();
    } catch (e) {} // 연결이 안 되면 저장해 둔 목록을 그대로 쓴다
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-wrong]'); if (!b) return;
    const open = b.nextElementSibling;
    if (open) { open.hidden = !open.hidden; return; }
    b.insertAdjacentHTML('afterend', `<form class="wrong-form" data-person="${h(b.dataset.wrong)}"><label>어떤 점이 다른가요?<textarea rows="3" maxlength="500" placeholder="예: 올해부터 5부로 올렸어요"></textarea></label><p class="sub">운영자만 읽어요. 전화번호는 적지 마세요.</p><button type="submit" class="btn primary big">운영자에게 보내기</button><p class="msg" role="status"></p></form>`);
    b.nextElementSibling.querySelector('textarea').focus();
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('.wrong-form'); if (!f) return;
    e.preventDefault();
    const p = state.data.people[Number(f.dataset.person)], body = f.querySelector('textarea').value.trim(), msg = f.querySelector('[role=status]'), btn = f.querySelector('button');
    if (!body) { msg.textContent = '어떤 점이 다른지 적어 주세요.'; return; }
    btn.disabled = true; msg.textContent = '보내는 중…';
    try {
      await api('dispute_create', { person_key: personKey(p), person_name: p.n, flags: p.f.map(x => [x[0], x[1]]), body });
      f.innerHTML = '<p class="msg" role="status">운영자에게 보냈어요. 확인되면 표시를 내려요.</p>';
    } catch (err) { btn.disabled = false; msg.textContent = errText(err); }
  });

  function boot(pack) {
    if (state.booted) return;
    state.booted = true; state.data = pack.data; state.version = pack.version;
    window.__DATA = pack.data;
    state.member = pack.data.kind === 'member';
    document.body.classList.toggle('member', state.member);
    window.twApi = api; window.twErr = errText;
    if (!state.member) applyCleared(pack.data, savedCleared());
    if (!state.member) startUsage();
    addScheduled(pack.data);
    show('app');
    const notice = ls.get('tw-notice'); if (notice) { ls.del('tw-notice'); banner(notice); }
    const s = document.createElement('script'); s.src = state.member ? 'member.js' : 'core.js';
    s.onload = () => { document.body.classList.add('ready'); if (state.member) route(); else { linkBox(); setupEntryLookup(); route(); syncCleared(); } checkRole(); };
    s.onerror = () => banner('화면을 불러오지 못했어요.', '다시 열기', () => location.reload());
    document.body.appendChild(s);
    $('nav').querySelector('[data-view="more"] span').textContent = state.admin ? '관리' : '더보기';
  }

  // ---- 큰 글씨: 누른 기기에서만 기억한다 ----
  function setBig(on) {
    document.body.classList.toggle('big', on);
    const b = $('bigBtn'); if (b) { b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '보통 글씨' : '큰 글씨'; }
  }
  $('bigBtn')?.addEventListener('click', () => { const on = !document.body.classList.contains('big'); ls.set('tw-big', on ? '1' : ''); setBig(on); });
  setBig(ls.get('tw-big') === '1');

  // ---- 아래 메뉴 ----
  const VIEWS = ['search', 'schedule', 'check', 'community', 'more', 'rules'];
  const TAB = { check: 'schedule', rules: 'more' }; // 아래 메뉴에 없는 화면이 속한 메뉴
  function route() {
    const [v, arg] = location.hash.replace('#', '').split('-');
    state.view = VIEWS.includes(v) ? v : 'search';
    if (state.member && (state.view === 'check' || state.view === 'rules')) state.view = 'search';
    for (const x of VIEWS) $('view-' + x).hidden = x !== state.view;
    for (const b of $('nav').querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.view === (TAB[state.view] || state.view) ? 'page' : 'false');
    document.body.classList.toggle('court-home', state.view === 'search');
    document.body.classList.toggle('court-calendar', state.view === 'schedule');
    document.body.classList.toggle('sched', state.view === 'schedule' || state.view === 'check');
    if (state.view === 'schedule') schedule();
    if (['search', 'more', 'schedule'].includes(state.view)) refreshSources();
    if (state.view === 'check') checkView(arg);
    if (state.view === 'rules') openRules();
    if (state.view === 'community') community(arg);
    if (state.view === 'more') more();
    window.scrollTo(0, 0);
    if (v === 'more' && arg === 'roster') $('kUrl').focus();
  }
  window.addEventListener('hashchange', () => { if (document.body.classList.contains('ready')) route(); });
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
  const myName = () => ls.get('tw-nick'); // 예전의 실명 저장값은 쓰지 않는다
  const pwMemory = {}; // 맞게 연 비밀글의 비밀번호는 화면을 닫기 전까지만 기억한다
  const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10V7a6 6 0 0 1 12 0v3M5 10h14v11H5z"/></svg>';
  const nameField = () => `<label class="field"><span>별명</span><input id="cName" maxlength="20" autocomplete="nickname" value="${h(myName())}" placeholder="예: 라켓초보"></label>`;
  const guideLink = '<a class="guide-link" href="#community-guide"><strong>공지</strong> 탁구원정대 사용 방법 <span aria-hidden="true">›</span></a>';
  function showGuide() {
    box().innerHTML = `<div class="chead"><a class="btn" href="#community">커뮤니티 목록</a></div>
      <article class="card2"><h2>탁구원정대 사용 방법</h2><p>탁구원정대는 무료 테스트 중입니다.</p>
      <h3>전국 대회 찾기</h3><p><a href="#schedule">대회일정</a>에서 예정 대회와 지난 대회를 볼 수 있어요. 지역을 고르고 대회명을 눌러 요강과 최신 일정을 확인하세요.</p>
      ${state.member ? '<h3>선수 찾기</h3><p><a href="#search">검색</a>에서 선수 이름을 두 글자 이상 적어 주세요. 같은 이름이 있으니 소속을 확인하세요. 글자가 작으면 <b>큰 글씨</b>를 누르세요. 승률(예선 통과·입상)은 휴대폰 인증으로 가입한 뒤에 볼 수 있어요. 부수 판정은 운영진만 <a href="#more">더보기</a>에서 로그인해 써요.</p>' : '<h3>선수 부수 확인하기</h3><p><a href="#more">더보기</a>에서 대회를 고른 뒤 <a href="#search">검색·판정</a>에서 선수 이름을 입력하세요. 글자가 작으면 사진 위의 <b>큰 글씨</b>를 누르세요. 오더지에 여러 선수가 있으면 사진을 찍거나 앨범에서 골라 한 번에 확인할 수 있어요. 판정은 참고용이며 최종 판단은 대회 운영진이 합니다.</p>'}
      <h3>문의와 오류 제보</h3><p><a href="#community-new">커뮤니티에 질문하기</a>에서 문제가 생긴 화면과 상황을 알려 주세요. 커뮤니티는 별명으로 쓰고, <b>비밀글</b>은 글쓴이와 운영자만 봐요. 연락처나 오더지 사진은 올리지 마세요.${state.member ? ' 본인 성적을 숨기고 싶으면 선수 카드의 <b>본인 성적 숨기기 요청</b>을 눌러 주세요.' : ' 선수 카드의 표시가 사실과 다르면 <b>사실과 달라요</b>를 눌러 알려 주세요.'}</p>
      ${state.member ? '' : '<h3>테스트 이용 통계</h3><p>운영 코드로 들어온 기기는 앱이 화면에 열려 있는 동안 임의의 브라우저 식별자로 최근 5분간 이용 기기 수를 집계해요. 같은 브라우저에서 여러 탭을 열어도 한 번으로 세어요.</p>'}</article>`;
  }
  let cSeq = 0;
  async function community(arg) {
    const seq = ++cSeq;
    if (arg === 'guide') return showGuide();
    if (arg === 'new') return writeForm();
    if (arg) return postView(Number(arg), seq);
    box().innerHTML = '<div class="chead"><h2>커뮤니티</h2><a class="btn primary" href="#community-new">질문하기</a></div><p class="sub">별명으로 자유롭게 물어보세요. 비밀글도 쓸 수 있어요.</p>' + guideLink + '<div id="plist"><p class="sub">불러오는 중…</p></div>';
    try {
      const r = await api('posts'); if (seq !== cSeq) return;
      $('plist').innerHTML = r.posts.length ? '<ul class="posts">' + r.posts.map(p => `<li><a href="#community-${p.id}">${p.secret && !p.title ? `<b>${LOCK}비밀글이에요</b><span>글쓴이와 운영자만 볼 수 있어요 · ${when(p.created_at)}</span>` : `<b>${p.secret ? LOCK : ''}${h(p.title)}</b><span>${h(p.author)} · ${when(p.created_at)} · 댓글 ${(p.comments && p.comments[0] && p.comments[0].count) || 0}</span>`}</a></li>`).join('') + '</ul>' : '<p class="empty">아직 글이 없어요. 첫 질문을 남겨 보세요.</p>';
    } catch (e) { if (seq === cSeq) $('plist').innerHTML = `<p class="empty">${h(errText(e))}</p>`; }
  }
  function writeForm() {
    box().innerHTML = `<div class="chead"><h2>질문하기</h2><a class="btn" href="#community">목록</a></div><form id="pform" class="form">${nameField()}<label class="field"><span>제목</span><input id="cTitle" maxlength="80"></label><label class="field"><span>내용</span><textarea id="cBody" rows="7" maxlength="4000"></textarea></label><p class="sub">별명으로 올라가요. 다른 사람의 연락처나 개인정보는 적지 마세요.</p><label class="secret-check"><input type="checkbox" id="cSecret"> 비밀글로 쓰기</label><label class="field" id="cPwWrap" hidden><span>글 비밀번호 (숫자 4자리, 글을 다시 볼 때 필요해요)</span><input id="cPw" inputmode="numeric" maxlength="4" autocomplete="off"></label><button class="btn primary big" type="submit">올리기</button><p class="msg" id="cMsg" role="status"></p></form>`;
    $('cSecret').addEventListener('change', e => { $('cPwWrap').hidden = !e.target.checked; });
    $('pform').addEventListener('submit', async e => {
      e.preventDefault();
      const author = $('cName').value.trim(), title = $('cTitle').value.trim(), body = $('cBody').value.trim();
      if (author.length < 2 || !title || !body) { $('cMsg').textContent = '별명(2글자 이상), 제목, 내용을 모두 적어 주세요.'; return; }
      const secret = $('cSecret').checked, pw = $('cPw').value.trim();
      if (secret && !/^\d{4}$/.test(pw)) { $('cMsg').textContent = '글 비밀번호는 숫자 4자리로 적어 주세요.'; return; }
      const btn = e.target.querySelector('button'); btn.disabled = true; $('cMsg').textContent = '올리는 중…';
      try { const r = await api('post_create', { author, title, body, secret, pw: secret ? pw : undefined }); ls.set('tw-nick', author); ls.del('tw-name'); if (secret) pwMemory[r.id] = pw; location.hash = 'community-' + r.id; }
      catch (err) { btn.disabled = false; $('cMsg').textContent = errText(err); }
    });
  }
  const delBtn = (action, id) => state.admin ? `<button type="button" class="btn small" data-del="${action}" data-id="${id}">삭제</button>` : '';
  async function postView(id, seq) {
    box().innerHTML = '<div class="chead"><a class="btn" href="#community">목록</a></div><p class="sub">불러오는 중…</p>';
    try {
      const { post, comments } = await api('post', { id, pw: pwMemory[id] }); if (seq !== cSeq) return;
      box().innerHTML = `<div class="chead"><a class="btn" href="#community">목록</a>${delBtn('post_delete', post.id)}</div><article class="post"><h2>${post.secret ? LOCK : ''}${h(post.title)}</h2><p class="by">${h(post.author)} · ${when(post.created_at)}</p><p class="body">${h(post.body)}</p></article><h3>댓글 ${comments.length}</h3><ul class="comments">${comments.map(c => `<li><p class="by">${h(c.author)} · ${when(c.created_at)} ${delBtn('comment_delete', c.id)}</p><p class="body">${h(c.body)}</p></li>`).join('')}</ul><form id="rform" class="form">${nameField()}<label class="field"><span>댓글</span><textarea id="cBody" rows="3" maxlength="2000"></textarea></label><button class="btn primary big" type="submit">댓글 올리기</button><p class="msg" id="cMsg" role="status"></p></form>`;
      $('rform').addEventListener('submit', async e => {
        e.preventDefault();
        const author = $('cName').value.trim(), body = $('cBody').value.trim();
        if (author.length < 2 || !body) { $('cMsg').textContent = '별명(2글자 이상)과 댓글을 적어 주세요.'; return; }
        const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
        try { await api('comment_create', { post_id: post.id, author, body, pw: pwMemory[post.id] }); ls.set('tw-nick', author); postView(post.id, ++cSeq); }
        catch (err) { btn.disabled = false; $('cMsg').textContent = errText(err); }
      });
    } catch (e) {
      if (seq !== cSeq) return;
      if (e.code === 'secret' || e.code === 'wrong_pw') return askPassword(id, e.code === 'wrong_pw' ? errText(e) : '');
      box().innerHTML = `<div class="chead"><a class="btn" href="#community">목록</a></div><p class="empty">${h(errText(e))}</p>`;
    }
  }
  function askPassword(id, message) {
    delete pwMemory[id];
    box().innerHTML = `<div class="chead"><a class="btn" href="#community">목록</a></div><form id="pwform" class="form"><h2>${LOCK}비밀글이에요</h2><label class="field"><span>글 비밀번호 (숫자 4자리)</span><input id="vPw" inputmode="numeric" maxlength="4" autocomplete="off"></label><button class="btn primary big" type="submit">열기</button><p class="msg" id="vMsg" role="status">${h(message)}</p></form>`;
    $('vPw').focus();
    $('pwform').addEventListener('submit', e => {
      e.preventDefault();
      const pw = $('vPw').value.trim();
      if (!/^\d{4}$/.test(pw)) { $('vMsg').textContent = '숫자 4자리를 적어 주세요.'; return; }
      pwMemory[id] = pw; postView(id, ++cSeq);
    });
  }
  $('community').addEventListener('click', async e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 삭제?'; return; }
    b.disabled = true;
    try { await api(b.dataset.del, { id: Number(b.dataset.id) }); if (b.dataset.del === 'post_delete') location.hash = 'community'; else community(location.hash.split('-')[1]); }
    catch (err) { b.disabled = false; b.textContent = errText(err); }
  });

  // ---- 더보기 / 관리 ----
  async function usageRequest(action, body = {}) {
    const res = await fetch(new URL('usage', CFG.api), {
      method: 'POST', headers: {'Content-Type':'application/json', apikey:CFG.key},
      body: JSON.stringify({action, code:state.code, ...body}), signal:AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error('usage');
    return res.json();
  }
  function startUsage() {
    let device = ls.get('tw-usage-device');
    if (!device) { device = crypto.randomUUID(); ls.set('tw-usage-device', device); }
    let last = 0;
    async function tick() {
      if (document.hidden || !state.code || Date.now() - last < 30000) return;
      last = Date.now();
      try { await usageRequest('pulse', {device}); } catch {}
      if (state.view === 'more' && state.admin) updateUsage();
    }
    tick();
    setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
  }
  async function updateUsage() {
    const out = $('usageStatus');
    if (!out || out.dataset.busy) return;
    out.dataset.busy = '1';
    try {
      const {active, members} = await usageRequest('stats');
      if (![active, members].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('usage');
      if (out !== $('usageStatus')) return;
      $('activeCount').textContent = active.toLocaleString('ko-KR') + '대';
      $('memberCount').textContent = members.toLocaleString('ko-KR') + '명';
      out.textContent = new Date().toLocaleTimeString('ko-KR') + ' 확인 · 1분마다 갱신';
    } catch { out.textContent = '통계를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.'; }
    finally { delete out.dataset.busy; }
  }
  function setAccess(code, admin) {
    state.code = code; state.admin = admin;
    ls.set('tw-code', code); ls.set('tw-admin', admin ? '1' : '0');
    $('nav').querySelector('[data-view="more"] span').textContent = admin ? '관리' : '더보기';
  }
  async function enterAdmin(e) {
    e.preventDefault();
    const form = e.currentTarget, button = form.querySelector('button'), msg = form.querySelector('[role=status]');
    const code = form.elements.access.value.trim().toUpperCase();
    button.disabled = true;
    try {
      const result = await api('hello', {code});
      if (result.admin !== true) { msg.textContent = '운영 코드예요. 관리자 코드를 입력해 주세요.'; return; }
      if (!form.isConnected || state.view !== 'more') return;
      setAccess(code, true);
      if (state.member) { await idbClear(); location.reload(); return; } // 운영 자료를 새로 받는다
      more(false);
    } catch (err) { msg.textContent = errText(err); }
    finally { button.disabled = false; }
  }
  const DISPUTE = { open: '확인 전', cleared: '표시 내림', kept: '그대로 둠' };
  async function loadDisputes() {
    const out = $('dispOut'); if (!out) return;
    try {
      const { disputes } = await api('dispute_list'); if (out !== $('dispOut')) return;
      disputes.sort((a, b) => (b.status === 'open') - (a.status === 'open'));
      const act = (d, status, label) => `<button type="button" class="btn" data-decide="${status}" data-id="${d.id}">${label}</button>`;
      out.innerHTML = disputes.length ? '<ul class="disputes">' + disputes.map(d => `<li><p class="by"><b>${h(d.person_name)}</b> · ${when(d.created_at)} · ${(d.flags || [])[0]?.[0] === 'hide' ? '성적 숨김 요청 · ' : ''}${DISPUTE[d.status] || ''}</p><p class="body">${h(d.body)}</p><details><summary>표시 내용 ${(d.flags || []).length}건</summary><ul>${(d.flags || []).map(f => `<li>${h(f[1])}</li>`).join('')}</ul></details><div class="row">${d.status === 'open' ? act(d, 'cleared', (d.flags || [])[0]?.[0] === 'hide' ? '숨김 처리' : '표시 내리기') + act(d, 'kept', '그대로 두기') : act(d, 'open', '다시 검토')}</div></li>`).join('') + '</ul>' : '<p class="sub">받은 신청이 없어요.</p>';
    } catch (e) { if (out === $('dispOut')) out.innerHTML = `<p class="sub">${h(errText(e))}</p>`; }
  }
  $('more').addEventListener('click', async e => {
    const b = e.target.closest('[data-decide]'); if (!b) return;
    b.disabled = true;
    try { await api('dispute_decide', { id: Number(b.dataset.id), status: b.dataset.decide }); await syncCleared(); loadDisputes(); }
    catch (err) { b.disabled = false; b.textContent = errText(err); }
  });
  function more(check = true) {
    if (state.member && !state.admin) return memberMore();
    const tourBox = $('tourBox'), rosterForm = $('kForm');
    $('more').innerHTML = `<h2>${state.admin ? '관리' : '더보기'}</h2>
      ${state.admin ? '<section class="card2"><h3>이용 현황</h3><dl class="usage-counts"><div><dt>최근 5분 이용 기기</dt><dd id="activeCount">—</dd></div><div><dt>가입자 수</dt><dd id="memberCount">—</dd></div></dl><p class="sub" id="usageStatus" role="status">집계 중…</p><button class="btn small" type="button" id="usageReload">새로고침</button></section>' : ''}
      ${state.admin ? '' : '<details class="card2"><summary>관리자 로그인</summary><form id="adminLogin" class="form"><p class="sub">최근 이용 기기와 가입자 수를 확인하려면 관리자 코드를 입력하세요.</p><label class="field"><span>관리자 코드</span><input type="password" name="access" required maxlength="128" autocomplete="off"></label><button class="btn primary" type="submit">관리 화면 열기</button><p role="status" class="msg"></p></form></details>'}
      ${state.admin ? `<section class="card2"><h3>판정 정확도</h3><button type="button" class="btn" id="accBtn">기록 불러오기</button><div id="accOut"></div></section>` : ''}
      <button type="button" class="btn quiet" id="outBtn">운영진 로그아웃</button>`;
    $('outBtn').before(tourBox, rosterForm);
    const adminBox = $('adminLogin')?.closest('details');
    if (adminBox) $('outBtn').before(adminBox); // 관리자 로그인은 맨 아래
    if (state.admin) { tourBox.insertAdjacentHTML('beforebegin', '<section class="card2"><h3>이의 신청</h3><div id="dispOut"><p class="sub">불러오는 중…</p></div></section>'); loadDisputes(); }
    if (state.admin) { $('tourBox').insertAdjacentHTML('beforebegin', '<section class="card2"><h3>회원 관리</h3><div id="memberOut"><p class="sub">불러오는 중…</p></div></section>'); loadMembers(); }
    if (state.token) { $('outBtn').insertAdjacentHTML('beforebegin', accountCard()); $('outBtn').hidden = true; }
    $('outBtn').addEventListener('click', e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '한 번 더 누르면 로그아웃해요'; return; } logout(); });
    $('adminLogin')?.addEventListener('submit', enterAdmin);
    if (check && state.code) {
      const code = state.code;
      api('hello').then(({admin}) => {
        if (state.code !== code || typeof admin !== 'boolean' || admin === state.admin) return;
        setAccess(code, admin);
        if (state.view === 'more') more(false);
      }).catch(() => {});
    }
    if (state.admin) {
      $('accBtn').addEventListener('click', accuracy);
      $('usageReload').addEventListener('click', updateUsage);
      updateUsage();
    }
  }

  // 대회 링크(타그로코리아·아이핑·에어핑) → 신청자 [소속, 이름, 신청부수] 목록
  const PLAYER = /([가-힣]{2,4})[A-Z]?\s*\(\s*(1[01]|[1-9]|0|선수?|[RHS])\s*부?\s*\)/g; // R·H는 숫자가 아닌 부수라 비교하지 않고 "확인"으로 보인다
  const tdText = tr => [...tr.querySelectorAll(':scope > td')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
  const rosterSupported = url => /^https?:\/\/(?:www\.)?(?:iping\.club|airping\.co\.kr|tagrokorea\.co\.kr)(?:[/?#]|$)/i.test(url || '');
  const PARSE = {
    tagro(doc) {
      const out = [];
      for (const tr of doc.querySelectorAll('tr')) {
        const td = tdText(tr); if (td.length < 3 || !/^\d+$/.test(td[0])) continue;
        for (const x of td[2].split(',')) { const m = x.trim().match(/^([가-힣]{2,4})[A-Z]?\s*\(([^)]*)\)$/); if (m) out.push([td[1], m[1], m[2].trim()]); }
      }
      return out;
    },
    // 아이핑: 팀 한 곳의 참가현황. 명단 구간만 읽는다 (참가비 줄은 "이름(15,000)"이라 걸리지 않음)
    iping(doc, org) {
      const all = doc.body.textContent.replace(/\s+/g, ' ');
      const from = all.indexOf('참가자명단이 잘못되었다면'), to = all.search(/입금하실 금액|접수마감일|복식이나 단체전만 신청한 명단/);
      const part = all.slice(from < 0 ? 0 : from, to > from ? to : undefined);
      return from < 0 ? [] : [...part.matchAll(PLAYER)].map(m => [org, m[1], m[2]]);
    },
    // 에어핑: 종목(부) 한 곳의 소속별 참가 인원 표
    airping(doc) {
      const out = [];
      for (const tr of doc.querySelectorAll('tr')) {
        const td = [...tr.querySelectorAll(':scope > td')]; if (td.length < 4 || !/^\d+$/.test(td[0].textContent.trim())) continue;
        const org = td[1].textContent.replace(/\s+/g, ' ').trim();
        for (const li of td[td.length - 1].querySelectorAll('li')) for (const m of li.textContent.matchAll(PLAYER)) out.push([org, m[1], m[2]]);
      }
      return out;
    },
  };
  async function fetchList(url, progress) {
    const idx = await api('entry_index', { url });
    if (largeOnly(idx.title)) throw Object.assign(new Error('large'), { code: 'large' });
    idx.pages = idx.pages.filter(x => !/라지볼/.test(x.label)); // 라지볼 종목은 부수 체계가 달라 빼고 읽는다
    if (!idx.pages.length) throw Object.assign(new Error('no_list'), { code: 'no_list' });
    const list = []; let failed = 0;
    for (let i = 0; i < idx.pages.length; i += 8) {
      if (progress && idx.pages.length > 1) progress(`명단을 읽고 있어요… ${i}/${idx.pages.length}`);
      const part = idx.pages.slice(i, i + 8);
      const r = await api('entry_pages', { urls: part.map(x => x.url) });
      r.pages.forEach((html, k) => { if (html === null) { failed++; return; } list.push(...PARSE[idx.site](new DOMParser().parseFromString(html, 'text/html'), part[k].label)); });
    }
    if (!list.length) throw Object.assign(new Error('no_list'), { code: 'no_list' });
    return { title: idx.title, list, note: failed ? `${idx.pages.length}쪽 중 ${failed}쪽은 읽지 못했어요. 다시 눌러 확인하세요.` : '' };
  }
  const listErr = e => e.code === 'large' ? '라지볼 대회는 거르지 않아요.' : e.code === 'bad_url' ? '타그로코리아·아이핑·에어핑의 대회 링크만 거를 수 있어요.' : e.code === 'no_list' ? '명단에서 선수를 찾지 못했어요. 아직 명단이 공개되지 않았을 수 있어요.' : e.code === 'site' ? '대회 사이트가 응답하지 않아요. 잠시 뒤 다시 해 주세요.' : errText(e);
  // 대회일정의 예정 대회도 검색 화면의 대회 목록에서 고를 수 있게 넣는다
  function addScheduled(data) {
    data.tours = data.tours || {};
    for (const x of (data.schedule && data.schedule.list) || []) {
      if (!x.d || largeOnly(x.title)) continue;
      if (data.tours[x.id]) Object.assign(data.tours[x.id], { sched: 1, d: x.d, e: x.e || x.d, t: x.title, u: x.url || data.tours[x.id].u });
      else data.tours[x.id] = { d: x.d, e: x.e || x.d, t: x.title, l: 'city', s: (x.types || []).includes('오픈') ? 'open' : 'local', u: x.url, sched: 1, y: (data.yogang || {})[x.id] ? 1 : 0 };
    }
  }
  // 더보기 화면에서 쓰는 명단 검사 폼은 탭을 오가도 입력과 결과를 유지한다.
  function linkBox() {
    $('more').insertAdjacentHTML('beforeend', `<form class="linkbox form" id="kForm">
      <label class="field"><span>접수 명단 링크</span><input id="kUrl" type="url" inputmode="url" autocomplete="off" placeholder="타그로·아이핑·에어핑 대회 링크"></label>
      <div class="kopts" id="kOpts"><label>여자 환산 <select id="kFem"><option value="0">없음</option><option value="1">+1</option><option value="2">+2</option><option value="3">+3</option></select></label><label class="check"><input type="checkbox" id="kOpen" checked> 선~3부는 참고만</label></div>
      <p class="msg" id="kHow"></p>
      <button class="btn primary big" type="submit">1차 거르기</button><p class="msg" id="kMsg" role="status"></p><div id="kOut"></div></form>`);
    let got = null, showAll = false;
    const draw = () => {
      const rule = curRule(), grp = rule && rule.grp;
      $('kOpts').hidden = !!grp;
      $('kHow').textContent = grp ? `"${grp.n}"의 요강 조건으로 걸러요.${grp.pairMin ? ' 팀 부수합은 여기서 확인하지 않아요.' : ''}` : rule ? `선택 대회: ${rule.title}. 위에서 부를 선택할 수 있어요.` : '위에서 대회를 선택하면 해당 대회 기준을 적용해요.';
      if (!got) { $('kOut').innerHTML = ''; return; }
      const norm = s => String(s || '').replace(/제\s*\d+\s*회|\d{4}년?|\([^)]*\)|[^가-힣]/g, '');
      const p = norm(rule && rule.title), q = norm(got.title);
      const warn = p && q && !p.includes(q) && !q.includes(p) ? `<p class="warn">고른 대회와 링크의 대회 이름이 달라요. 링크: ${h(got.title)}</p>` : '';
      $('kOut').innerHTML = warn + judgedHtml(judgeEntries(got.list, Number($('kFem').value), $('kOpen').checked, rule), got.title, !showAll);
    };
    let requestId = 0;
    const invalidate = () => { requestId++; got = null; $('kOut').textContent = ''; $('kMsg').textContent = ''; $('kForm').querySelector('[type=submit]').disabled = false; };
    const pick = () => {
      invalidate();
      $('kUrl').value = '';
      const rule = curRule(); $('kFem').value = String(rule && rule.fem && rule.fem.length ? Math.max(...rule.fem) : 3);
      const x = sched().find(v => v.id === photoSel.t);
      if (rosterSupported(x?.url)) $('kUrl').value = x.url;
      draw();
    };
    for (const id of ['photoTour', 'photoDiv']) $(id).addEventListener('change', id === 'photoTour' ? pick : draw);
    $('kFem').addEventListener('change', draw); $('kOpen').addEventListener('change', draw);
    $('kUrl').addEventListener('input', invalidate);
    $('kOut').addEventListener('click', e => { if (e.target.closest('[data-all]')) { showAll = !showAll; draw(); } });
    $('kForm').addEventListener('submit', async e => {
      e.preventDefault();
      const url = $('kUrl').value.trim(); if (!/^https?:\/\//.test(url)) { $('kMsg').textContent = '대회 링크를 붙여 넣어 주세요.'; return; }
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; $('kMsg').textContent = '명단을 가져오고 있어요…'; got = null; showAll = false; draw();
      const ticket = ++requestId;
      try {
        const result = await fetchList(url, t => { if (ticket === requestId) $('kMsg').textContent = t; });
        if (ticket === requestId) { got = result; $('kMsg').textContent = got.note; draw(); }
      } catch (err) { if (ticket === requestId) $('kMsg').textContent = listErr(err); }
      finally { if (ticket === requestId) btn.disabled = false; }
    });
    pick();
  }
  function setupEntryLookup() {
    $('searchOut').insertAdjacentHTML('beforebegin', '<div id="entryLookup" hidden><button type="button" class="btn" id="entryCheck">이번 대회 접수 여부 확인</button><p class="msg" id="entryAnswer" role="status"></p></div>');
    let version = 0, previous = '', cache = null;
    function sync() {
      const name = $('q').value.replace(/\s+/g, '');
      const key = JSON.stringify([photoSel.t, name]);
      if (key !== previous) {
        previous = key; version++;
        $('entryAnswer').textContent = '';
        $('entryCheck').disabled = false;
      }
      $('entryLookup').hidden = !photoSel.t || name.length < 2;
    }
    document.addEventListener('tour-search', sync);
    sync();
    $('entryCheck').addEventListener('click', async () => {
      const id = photoSel.t, name = $('q').value.replace(/\s+/g, '');
      const ticket = ++version, msg = $('entryAnswer');
      $('entryCheck').disabled = true;
      msg.textContent = '공개 접수 명단을 확인하고 있어요…';
      try {
        const event = sched().find(x => x.id === id);
        const url = event?.url || state.data.tours[id]?.u;
        let result;
        if (rosterSupported(url)) {
          if (cache?.url === url && Date.now() < cache.until) result = cache.result;
          else {
            result = await fetchList(url);
            if (ticket !== version) return;
            if (!result.note) cache = {url, result, until: Date.now() + 60000};
          }
        } else if (event?.entries?.length) result = {list:event.entries, note:'저장된 접수 명단 기준이에요.'};
        else { msg.textContent = '이 대회의 접수 명단은 앱에서 조회할 수 없어요. 대회 원문에서 확인해 주세요.'; return; }
        if (ticket !== version) return;
        const matches = result.list.filter(([, n]) => n === name);
        const orgs = [...new Set(matches.map(([org]) => org).filter(Boolean))];
        msg.textContent = (matches.length
          ? `접수 명단에 ‘${name}’ 이름이 있어요.${orgs.length ? ' 등록 소속: ' + orgs.join(', ') : ' 동명이인 여부를 확인해 주세요.'}`
          : `조회한 명단에서 ‘${name}’ 이름을 찾지 못했어요.`) + (result.note ? ' ' + result.note : '');
      } catch (err) { if (ticket === version) msg.textContent = '접수 여부를 확인하지 못했어요. ' + listErr(err); }
      finally { if (ticket === version) $('entryCheck').disabled = false; }
    });
  }
  function judgeEntries(list, fem, openLow, sel) {
    const byKey = new Map();
    for (const [org, name, raw] of list) { const k = name + '|' + org; if (!byKey.has(k)) byKey.set(k, { name, org, raws: [] }); if (!byKey.get(k).raws.includes(raw)) byKey.get(k).raws.push(raw); }
    const GW = /강원|춘천|원주|강릉|동해|태백|속초|삼척|홍천|횡성|영월|평창|정선|철원|화천|양구|인제|양양|고성/;
    const rows = []; let nameOnly = 0, none = 0;
    for (const p of byKey.values()) {
      const cands = findCands(p.name); if (!cands.length) { none++; continue; }
      const ch = choose(cands, p.org), gw = GW.test(p.org);
      if (!ch.confirmed && !gw) { nameOnly++; continue; }
      const c = cands[ch.i !== null ? ch.i : 0];
      const divs = p.raws.map(x => parseDiv(x)).filter(x => x !== null), worst = divs.length ? Math.max(...divs) : null;
      let res;
      if (sel && sel.grp) res = eligible(c, sel, sel.grp, worst, ch.confirmed); // 고른 부의 요강 조건
      else {
        const basis = sel && sel.basis ? (sel.basis === 'reg' ? 'local' : sel.basis) : 'local';
        const rule = openLow && worst !== null && worst <= 3 ? { basis: 'open', fem: [], group: '' } : { basis, fem: fem ? [fem] : [], group: 'mix' };
        res = judge(c, worst, ch.confirmed, Date.now(), rule);
      }
      rows.push({ p, c, res });
    }
    const ORDER = ['unfit', 'bad', 'check', 'nodiv', 'pick', 'fit', 'ok', 'unknown', 'ref'];
    rows.sort((a, b) => ORDER.indexOf(a.res.v) - ORDER.indexOf(b.res.v) || a.p.org.localeCompare(b.p.org, 'ko'));
    return { rows, people: byKey.size, nameOnly, none };
  }
  function judgedHtml({ rows, people, nameOnly, none }, title, flaggedOnly) {
    const count = k => rows.filter(x => x.res.v === k).length;
    return `<p class="sum">${title ? `<b>${h(title)}</b><br>` : ''}신청 ${people}명 · 강원 기록 있는 선수 ${rows.length}명 · 부적합·의심 ${count('bad') + count('unfit')} · 확인 필요 ${count('check')} · 적합·문제 안 보임 ${count('ok') + count('fit')} · 강원 기록 없음 ${none} · 이름만 같음 ${nameOnly}</p>` +
      rows.filter(x => !flaggedOnly || ['unfit', 'bad', 'check', 'nodiv', 'pick'].includes(x.res.v)).map(({ p, c, res }) => `<div class="verdict v-${res.v}"><div class="vhead"><span class="badge v-${res.v}">${h(VLABEL[res.v])}</span><b>${h(p.name)}</b><small>${h(p.org)} · 신청 ${h(p.raws.join('·'))}${c.reg ? ' · 협회 ' + h(c.reg.region + ' ' + dv(c.reg.div)) : ''}</small></div><ul>${(p.raws.length > 1 ? ['같은 소속에 이 이름이 여러 부수로 있어요. 두 사람인지 확인하세요'] : []).concat(res.why).map(w => `<li>${h(w.replace('오더지에서 부수를 읽지 못했어요. 부수를 고르면 판정해요.', '신청 부수가 숫자가 아니라서(R·H 등) 비교하지 못했어요').replace('오더지에 적힌', '신청한').replace('적힌 부수', '신청 부수').replace('로 적힘', '로 신청'))}</li>`).join('')}</ul></div>`).join('') +
      (flaggedOnly !== undefined ? `<button type="button" class="btn" data-all>${flaggedOnly ? '문제 안 보이는 선수까지 모두 보기' : '확인할 선수만 보기'}</button>` : '') +
      '<p class="sub">강원 자료만으로 본 1차 참고 결과예요. 저장되지 않아요.</p>';
  }

  // ---- 대회일정 (타임라인) ----
  const CITIES = ['춘천', '원주', '강릉', '동해', '태백', '속초', '삼척', '홍천', '횡성', '영월', '평창', '정선', '철원', '화천', '양구', '인제', '고성', '양양'];
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateOf = s => new Date(s + 'T00:00:00');
  const favs = () => { try { return new Set(JSON.parse(ls.get('tw-fav') || '[]')); } catch (e) { return new Set(); } };
  const BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h12a1 1 0 0 1 1 1v16l-7-4.3-7 4.3v-16a1 1 0 0 1 1-1z"/></svg>';
  let liveRows = [], liveMessage = '', busy = false, nextRefresh = 0;
  const extraFeeds = new Map();
  const feedFiles = ['additional-schedule.json', 'mytt-ttplay.json', 'app-calendar-archive.json'];
  const dataBranch = 'https://raw.githubusercontent.com/takgudae/takgudae.github.io/schedule-data/';
  async function loadExtraFeeds() {
    await Promise.all(feedFiles.map(async file => {
      const archived = file === 'app-calendar-archive.json';
      if (archived && extraFeeds.has(file)) return;
      const urls = archived ? [file] : [dataBranch + file, file];
      for (const url of urls) {
        try {
          const res = await fetch(url, {cache:'no-cache', signal:AbortSignal.timeout(7000)});
          if (!res.ok) continue;
          const data = await res.json();
          if (!Array.isArray(data.list)) continue;
          const previous = extraFeeds.get(file);
          if (!previous || !previous.checkedAt || data.checkedAt >= previous.checkedAt) extraFeeds.set(file, data);
          return;
        } catch { /* Try the copy included with this release. */ }
      }
    }));
  }
  const compactTitle = s => (s || '').normalize('NFKC').toLowerCase()
    .replace(/전국\s*open/gi, '전국오픈').replace(/[\s·ㆍ「」『』“”]/g, '');
  // Verified against the dated notices from the same organizer (ladypingpong).
  const verifiedLeague = new Set(['ABold_match2380416', 'ABold_match2380469', 'SSN-2734.00']);
  function eventLinkKey(row) {
    if (!row.url || !row.d) return '';
    try {
      const url = new URL(row.url);
      if (![...url.searchParams.keys()].some(k => /^(wr_id|idx|id|contestId|mg_idx|raceSeq|VCode|seq)$/i.test(k)) &&
          !/^\/c\d+\/?$/.test(url.pathname)) return '';
      for (const k of [...url.searchParams.keys()]) if (/^utm_/i.test(k)) url.searchParams.delete(k);
      url.searchParams.sort();
      return [row.d, url.hostname.replace(/^www\./, ''), url.pathname, url.searchParams].join('|');
    } catch { return ''; }
  }
  function uniqueEvents(rows) {
    const buckets = new Map(), links = new Map(), result = [];
    for (const row of rows) {
      if (!row.d || !row.title) { result.push(row); continue; }
      const verified = row.d === '2026-12-12' && verifiedLeague.has(row.id);
      const key = row.d + '|' + (verified ? 'ladypingpong/20261212' : compactTitle(row.title));
      const link = eventLinkKey(row);
      const group = buckets.get(key) || [];
      const prior = links.get(link) || group.find(x => verified ||
        (x.src && row.src && x.src !== row.src &&
        !['region', 'city', 'place'].some(field => x[field] && row[field] && compactTitle(x[field]) !== compactTitle(row[field]))));
      if (prior) {
        for (const field of ['region','city','place','url']) if (!prior[field] && row[field]) prior[field] = row[field];
        prior.aliases.push(row.id);
        if (link) links.set(link, prior);
      } else {
        const item = {...row, aliases:[row.id]};
        group.push(item); buckets.set(key, group); result.push(item);
        if (link) links.set(link, item);
      }
    }
    return result;
  }
  function sched() {
    const byId = new Map((state.data.schedule?.list || []).map(x => [x.id, x]));
    for (const x of liveRows) byId.set(x.id, { ...byId.get(x.id), ...x });
    for (const file of feedFiles) for (const x of extraFeeds.get(file)?.list || []) if (!byId.has(x.id)) byId.set(x.id, x);
    return [...byId.values()];
  }
  let originalTours;
  let addedTourIds = [];
  function syncTournamentChoices() {
    const today = tournamentDay();
    const tours = state.data.tours;
    originalTours ??= new Map(Object.entries(tours).map(([id, tour]) => [id, { ...tour }]));
    for (const id of addedTourIds) {
      if (originalTours.has(id)) tours[id] = { ...originalTours.get(id) };
      else delete tours[id];
    }
    const upcoming = uniqueEvents(sched().filter(x => x.d && (x.e || x.d) >= today && !largeOnly(x.title)));
    addedTourIds = upcoming.map(x => x.id);
    addScheduled({ tours, schedule: { list: upcoming }, yogang: state.data.yogang });
    renderTour();
  }
  function largeOnly(title) { return /라지볼|라지부/.test(title || '') && !/일반/.test(title); }
  async function refreshSources() {
    if (busy || document.hidden || !document.body.classList.contains('ready') ||
        !['search', 'more', 'schedule'].includes(state.view) || Date.now() < nextRefresh) return;
    busy = true;
    nextRefresh = Date.now() + 60000;
    const extras = loadExtraFeeds().then(() => {
      syncTournamentChoices();
      if (state.view === 'schedule') schedule();
    });
    try {
      if (!liveRows.length) {
        const snapshot = (await idbGet('nationalSchedule')) ||
          await fetch('nationwide.json').then(r => r.ok ? r.json() : null).catch(() => null);
        if (snapshot?.scope === 'national') {
          liveRows = snapshot.list;
          syncTournamentChoices();
          liveMessage = '전국 일정 저장본 · ' + snapshot.checkedAt.slice(0, 10);
          if (state.view === 'schedule' && !document.querySelector('[name="filter-tour"]:checked')) schedule();
        }
      }
      const res = await fetch(new URL('tournament-schedule', CFG.api), {cache:'no-store', signal:AbortSignal.timeout(45000)});
      if (!res.ok) throw Error('source');
      const data = await res.json();
      if (data.scope !== 'national' || !data.sources?.includes('타그로코리아') || !Array.isArray(data.list)) throw Error('scope');
      const failed = new Set(data.failed);
      const sourceRefresh = Date.parse(data.checkedAt) + (failed.size ? 300000 : 3600000);
      if (Number.isFinite(sourceRefresh)) nextRefresh = Math.max(nextRefresh, sourceRefresh);
      liveRows = [...liveRows.filter(x => failed.has(x.src)), ...data.list];
      if (!failed.size) await idbSet('nationalSchedule', data);
      syncTournamentChoices();
      liveMessage = '전국 일정 · '+ data.checkedAt.slice(0,10) +' 원본 확인' + (failed.size ? ' · 갱신 대기: '+[...failed].join(', ') : '');
    } catch {
      liveMessage = (liveMessage.split(' · 갱신 대기')[0] || '전국 일정') + ' · 갱신 대기';
    }
    finally { await extras; busy = false; }
    if (state.view === 'schedule' && !document.querySelector('[name="filter-tour"]:checked')) schedule();
  }
  setInterval(refreshSources, 60000);
  document.addEventListener('visibilitychange', refreshSources);
  // 이번 주(일요일까지) → 이번 달 → 월별. 날짜가 없으면 맨 아래 "날짜 미정"
  function groupName(x, now) {
    if (!x.d) return '날짜 미정';
    const sun = new Date(now); sun.setDate(now.getDate() + ((7 - now.getDay()) % 7));
    if (x.d <= ymd(sun)) return '이번 주';
    const d = dateOf(x.d), gap = (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth();
    if (gap === 0) return '이번 달';
    return gap >= 12 ? `${d.getFullYear()}년 ${d.getMonth() + 1}월` : `${d.getMonth() + 1}월`;
  }
  // ---- 장소와 대회 구분 ----
  // 일정에 장소가 없는 대회는 대회 안내 페이지에서 읽어 와 기기에 7일 동안 기억한다
  const VENUE_PAGE = /^https:\/\/(www\.)?(iping\.club\/\?id=\d+&pg=CV2?&m=3$|airping\.co\.kr\/04match\/|superstar\.kr\/open\/Do\.jsp\?)/;
  const venueStore = (() => { try { const all = JSON.parse(ls.get('tw-venues') || '{}'); for (const k in all) if (Date.now() - all[k].at > 7 * 864e5) delete all[k]; return all; } catch (e) { return {}; } })();
  const venueAsked = new Set(), venueWaiting = new Set();
  const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V9l8-5 8 5v12M9 21v-6h6v6M2 21h20"/></svg>';
  const kindTag = kind => `<span class="tg kind kind-${kind}">${TW_EVENT.LABEL[kind]}</span>`;
  function placeLine(x) {
    const place = TW_EVENT.shortPlace(x.place || (venueStore[x.url] || {}).place);
    const days = x.d && x.e && x.e > x.d ? Math.round((dateOf(x.e) - dateOf(x.d)) / 864e5) : 0;
    const hall = place ? `${PIN}<span class="sch-hall">${h(place)}</span>` : venueWaiting.has(x.url) ? '<span class="sch-wait">장소 확인 중…</span>' : '';
    const stay = days > 0 && days < 7 ? `<span class="sch-days">${days}박 ${days + 1}일</span>` : '';
    return hall || stay ? `<p class="sch-place">${hall}${stay}</p>` : '';
  }
  async function fillVenues(list) {
    const urls = [...new Set(list.filter(x => !x.place && VENUE_PAGE.test(x.url || '') && !venueStore[x.url] && !venueAsked.has(x.url)).map(x => x.url))].slice(0, 40);
    if (!urls.length) return;
    // 화면 전체를 다시 그리지 않고 해당 줄의 장소와 구분만 바꾼다 (고르던 목록이 닫히지 않게)
    const update = () => {
      for (const li of document.querySelectorAll('#schedule .sch[data-u]')) {
        const x = list.find(v => v.url === li.dataset.u); if (!x || !urls.includes(x.url)) continue;
        li.querySelector('.sch-place')?.remove();
        li.querySelector('.sch-name').insertAdjacentHTML('afterend', placeLine(x));
        const kind = TW_EVENT.kindOf(x, (venueStore[x.url] || {}).kind);
        if (!kind) continue;
        if (!li.querySelector('.sch-tags')) li.querySelector('.sch-name').insertAdjacentHTML('beforebegin', '<p class="sch-tags"></p>');
        const tags = li.querySelector('.sch-tags');
        tags.querySelector('.kind')?.remove();
        tags.querySelector('.tg-open')?.remove();
        tags.insertAdjacentHTML('afterbegin', kindTag(kind));
      }
    };
    urls.forEach(u => { venueAsked.add(u); venueWaiting.add(u); });
    update();
    try {
      const { venues } = await api('venues', { urls });
      for (const [u, v] of Object.entries(venues || {})) venueStore[u] = { ...v, at: Date.now() };
      ls.set('tw-venues', JSON.stringify(venueStore));
    } catch (e) {} // 못 읽으면 장소 줄만 비워 두고, 다음에 앱을 열 때 다시 묻는다
    urls.forEach(u => venueWaiting.delete(u));
    update();
  }
  function row(x, week, fav) {
    const d = x.d ? dateOf(x.d) : null;
    const name = /^(?:https:\/\/|http:\/\/www\.ttplay\.co\.kr\/sports\/)/i.test(x.url || '') ? `<a class="sch-name" href="${h(x.url)}" target="_blank" rel="noopener">${h(x.title)}</a>` : `<span class="sch-name">${h(x.title)}</span>`;
    const cls = { '부수제': 'div', '오픈': 'open', '단체전': 'team' };
    const kind = TW_EVENT.kindOf(x, (venueStore[x.url] || {}).kind);
    const tags = (kind ? kindTag(kind) : '') + (x.types || []).filter(t => !(kind && t === '오픈')).map(t => `<span class="tg tg-${cls[t] || 'team'}">${h(t)}</span>`).join('') +
      (!largeOnly(x.title) && x.entries && x.entries.length ? `<a class="tg tg-check" href="#check-${h(x.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.500V19M10 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM15.500 9l2 2 3.500-4"/></svg>명단 판정 가능</a>` : '');
    return `<li class="sch${week ? ' week' : ''}" data-u="${h(x.url || '')}"><div class="sch-date">${d ? `<span>${d.getMonth() + 1}월</span><b>${d.getDate()}</b><span>${WD[d.getDay()]}</span>` : '<span>미정</span>'}</div>
      <div class="sch-main">${tags ? `<p class="sch-tags">${tags}</p>` : ''}${name}${placeLine(x)}${!state.member && !largeOnly(x.title) && state.data.tours[x.id] && rosterSupported(x.url) ? `<label class="sch-pick"><input type="radio" name="filter-tour" value="${h(x.id)}"><span>신청 명단 확인</span></label>` : ''}</div>
      <button type="button" class="sch-fav" data-fav="${h(x.id)}" data-aliases="${h(JSON.stringify(x.aliases || [x.id]))}" aria-pressed="${fav}" aria-label="${h(x.title)} 관심 대회 저장">${BOOKMARK}</button></li>`;
  }
  let schedulePeriod = 'upcoming', scheduleLimit = 50;
  function pastSchedule(today) {
    const archived = new Map();
    for (const [id, tour] of tourChoices()) {
      if (!tour.d || tour.d >= today) continue;
      const title = tour.t || '';
      const cities = CITIES.filter(city => title.includes(city));
      archived.set(id, { id, title, d: tour.d, url: tour.u, city: tour.city || (cities.length === 1 ? cities[0] : '') });
    }
    for (const item of sched()) {
      if (item.d && (item.e || item.d) < today) archived.set(item.id, { ...archived.get(item.id), ...item });
      else archived.delete(item.id);
    }
    return [...archived.values()].sort((a, b) => b.d.localeCompare(a.d));
  }
  // 저장해 둔 지역이 지금 목록에 없는 옛 값(동네 이름 등)이면 전국으로 본다
  function regionPick() {
    const v = ls.get('tw-region');
    return TW_AREA.PROVINCES.includes(v) || TW_AREA.GANGWON.includes(v) || v === TW_AREA.UNKNOWN ? v : '';
  }
  // 대회가 있는 지역만, 몇 개인지와 함께 보여 준다. 여러 지역 대회는 각 지역에 모두 센다.
  function regionOptions(events, region) {
    const count = new Map();
    for (const x of events) {
      const a = TW_AREA.areaOf(x);
      for (const k of a.prov.length ? [...a.prov, ...a.city] : [TW_AREA.UNKNOWN]) count.set(k, (count.get(k) || 0) + 1);
    }
    const opt = v => `<option value="${h(v)}"${v === region ? ' selected' : ''}>${h(v)} (${count.get(v) || 0})</option>`;
    const some = keys => keys.filter(k => count.get(k) || k === region);
    const group = (label, keys) => keys.length ? `<optgroup label="${label}">${keys.map(opt).join('')}</optgroup>` : '';
    return `<option value="">전국 전체 (${events.length})</option>` + group('시·도', some(TW_AREA.PROVINCES)) + group('강원 시·군', some(TW_AREA.GANGWON)) + some([TW_AREA.UNKNOWN]).map(opt).join('');
  }
  function schedule() {
    const now = dateOf(tournamentDay());
    const today = ymd(now), region = regionPick(), mine = favs();
    const upcoming = sched().filter(x => !x.d || (x.e || x.d) >= today).sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'));
    const past = schedulePeriod === 'past';
    const source = past ? pastSchedule(today) : upcoming;
    const events = uniqueEvents(source);
    const list = events.filter(x => TW_AREA.matches(x, region));
    const groups = new Map(); for (const x of list) { const g = past ? `${x.d.slice(0, 4)}년 ${Number(x.d.slice(5, 7))}월` : groupName(x, now); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
    let remaining = scheduleLimit;
    if (!past) setTimeout(() => fillVenues(list.slice(0, scheduleLimit)), 0);
    const body = list.length ? [...groups].map(([g, xs]) => { const visible = xs.slice(0, remaining); remaining -= visible.length; if (!visible.length) return ''; return `<h3 class="sch-group">${h(g)}<span>${xs.length}개 대회</span></h3><ul class="sch-list">${visible.map(x => row(x, g === '이번 주', (x.aliases || [x.id]).some(id => mine.has(id)))).join('')}</ul>`; }).join('')
      : `<div class="sch-empty"><p><b>${h(region || '전국')} 지역에 ${past ? '지난' : '예정된'} 대회가 없어요.</b></p>
          ${!past ? '<p>확인된 새 대회가 있으면 이곳에 표시해요.</p><button type="button" class="period-action" data-period="past">지난 대회 보기 →</button>' : ''}
          ${region ? '<button type="button" class="btn" data-region-all>전체 지역 보기</button>' : ''}</div>`;
    const sc = state.data.schedule || {};
    $('schedule').innerHTML = `<div class="sch-head"><h2>대회일정</h2><label class="sch-region"><span class="sr">지역 고르기</span><select id="schRegion">${regionOptions(events, region)}</select></label></div>
      <div class="period-switch" aria-label="대회 기간"><button type="button" data-period="upcoming" aria-pressed="${!past}">예정 대회</button><button type="button" data-period="past" aria-pressed="${past}">지난 대회</button></div>${body}${list.length > scheduleLimit ? '<button type="button" class="btn" data-more-events>대회 더 보기</button>' : ''}
      <p class="sch-foot">${h(liveMessage)}<br>저장 자료 · ${sc.checkedAt ? `${h(sc.checkedAt.slice(5).replace('-', '.'))} 확인` : '확인 날짜 없음'} · 아이핑·에어핑·타그로코리아 원본 기준.${(sc.failed || []).length ? ` 이번에 ${h(sc.failed.join(', '))}는 확인하지 못했어요.` : ''} 추가 일정은 대회명을 눌러 원문을 확인하세요.</p>`;
  }
  $('schedule').addEventListener('change', e => { if (e.target.name === 'filter-tour') {
      $('photoTour').value = e.target.value;
      $('photoTour').dispatchEvent(new Event('change'));
      location.hash = 'more-roster';
      return;
    }
    if (e.target.id === 'schRegion') { scheduleLimit = 50; ls.set('tw-region', e.target.value); schedule(); $('schRegion').focus(); } });
  $('schedule').addEventListener('click', e => {
    if (e.target.closest('[data-more-events]')) { scheduleLimit += 50; schedule(); return; }
    const period = e.target.closest('[data-period]');
    if (period) {
      scheduleLimit = 50;
      schedulePeriod = period.dataset.period;
      schedule();
      $('schedule').querySelector('.period-switch [aria-pressed="true"]').focus();
      return;
    }
    if (e.target.closest('[data-region-all]')) { ls.set('tw-region', ''); schedule(); return; }
    const b = e.target.closest('[data-fav]'); if (!b) return;
    const set = favs(), ids = JSON.parse(b.dataset.aliases), on = !ids.some(id => set.has(id));
    if (on) set.add(b.dataset.fav); else ids.forEach(id => set.delete(id));
    ls.set('tw-fav', JSON.stringify([...set])); b.setAttribute('aria-pressed', String(on));
  });
  // 대회별 명단 판정 화면
  function checkView(id) {
    const x = sched().find(q => q.id === id), box = $('check');
    if (!x || !x.entries || !x.entries.length) { box.innerHTML = '<div class="chead"><a class="btn" href="#schedule">대회일정</a></div><p class="empty">이 대회는 판정할 신청 명단이 없어요.</p>'; return; }
    const rule = ((state.data.tours || {})[id] || {}).rule, fem = rule && rule.fem && rule.fem.length ? Math.max(...rule.fem) : 3;
    box.innerHTML = `<div class="chead"><a class="btn" href="#schedule">대회일정</a></div><h2>${h(x.title)}</h2><p class="sub">신청자 명단 ${h((state.data.schedule.checkedAt || '').slice(5).replace('-', '.'))} 기준이에요. 그 뒤 바뀐 내용은 다음 갱신 때 반영돼요. 아래 조건은 대회 요강에 맞게 바꾸세요.</p>
      <div class="form"><label class="field"><span>여자 환산 (남자·혼성부)</span><select id="vFem">${[0, 1, 2, 3].map(n => `<option value="${n}"${n === fem ? ' selected' : ''}>${n ? '+' + n : '없음'}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="vOpen" checked> 선~3부는 오픈부수라 참고만</label></div><div id="vOut"></div>`;
    const draw = () => { $('vOut').innerHTML = judgedHtml(judgeEntries(x.entries, Number($('vFem').value), $('vOpen').checked), ''); };
    $('vFem').addEventListener('change', draw); $('vOpen').addEventListener('change', draw); draw();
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

  // 위쪽 제목(점 포함)을 누르면 홈(검색·판정) 맨 위로 간다
  document.querySelector('#app header h1').addEventListener('click', e => {
    e.preventDefault();
    if (location.hash !== '#search') location.hash = 'search';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  // ---- 가입(성적 비율 보기)과 운영진 로그인. 가입 화면은 config.js의 auth가 'phone'일 때만 켠다 ----
  const PHONE_MODE = CFG.auth === 'phone';
  const authUrl = p => new URL('/auth/v1/' + p, CFG.api).href;
  async function authCall(path, body) {
    let r;
    try { r = await fetch(authUrl(path), { method: 'POST', headers: { 'content-type': 'application/json', apikey: CFG.key }, body: JSON.stringify(body) }); }
    catch (e) { throw Object.assign(new Error('network'), { code: 'network' }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error('auth'), { code: j.error_code || (r.status === 429 ? 'over_sms_send_rate_limit' : 'auth') });
    return j;
  }
  function saveSession(s) { state.token = s.access_token; ls.set('tw-token', s.access_token); ls.set('tw-refresh', s.refresh_token); }
  let refreshing = null;
  function refreshSession() { // true: 새로 받음, false: 다시 로그인 필요, null: 연결 안 됨
    refreshing ||= (async () => {
      const token = ls.get('tw-refresh'); if (!token) return false;
      try { saveSession(await authCall('token?grant_type=refresh_token', { refresh_token: token })); return true; }
      catch (e) { return e.code === 'network' ? null : false; }
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  const isStaffRole = role => role === 'staff' || role === 'admin';
  async function enterAs(me) { // 권한에 맞는 자료를 다시 받는다
    ls.set('tw-staff', isStaffRole(me.role) ? '1' : '0'); ls.set('tw-nick-account', me.nickname || '');
    await idbClear(); location.reload();
  }
  // 승인·해제로 권한이 바뀌면 저장해 둔 자료를 지우고 다시 받는다
  async function checkRole() {
    if (!state.token || state.code) return;
    try {
      const me = await api('me');
      if (!me.joined) { if (ls.get('tw-nick-account')) logout('가입 정보가 없어요. 다시 가입해 주세요.'); return; } // 가입을 마치기 전이면 그대로 둔다
      const staff = isStaffRole(me.role) ? '1' : '0';
      if (staff !== (ls.get('tw-staff') || '0')) { ls.set('tw-staff', staff); await idbClear(); location.reload(); }
    } catch (e) { if (e.code === 'blocked') logout(errText(e)); }
  }
  let gateStep = null;
  function buildGate() {
    const gate = $('gate'), codeForm = $('gateForm');
    gate.querySelector('p').textContent = '휴대폰 번호로 가입하면 선수별 승률(예선 통과·입상)을 볼 수 있어요. 비밀번호는 필요 없어요.';
    codeForm.hidden = true;
    codeForm.insertAdjacentHTML('beforebegin', `
      <form id="phoneForm" class="gate-step"><input id="phoneIn" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="13" placeholder="010-0000-0000" aria-label="휴대폰 번호"><button class="btn primary big" type="submit">인증번호 받기</button></form>
      <form id="otpForm" class="gate-step" hidden><p id="otpTo"></p><input id="otpIn" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="인증번호 6자리" aria-label="인증번호"><button class="btn primary big" type="submit">확인</button><button type="button" class="btn quiet" id="otpBack">번호 다시 입력</button></form>
      <form id="joinForm" class="gate-step" hidden><input id="nickIn" maxlength="20" placeholder="별명 (2글자 이상)" aria-label="별명">
        <label class="agree"><input type="checkbox" id="agreeIn"> 개인정보 수집·이용에 동의해요 (필수, 만 14세 이상)</label>
        <details class="privacy"><summary>무엇을 수집하나요?</summary><p>휴대폰 번호와 별명을 본인 확인과 이용 관리에만 써요. 탈퇴하면 바로 지워요. 동의하지 않으면 가입할 수 없어요.</p></details>
        <button class="btn primary big" type="submit">가입하고 승률 보기</button></form>`);
    $('gateMsg').insertAdjacentHTML('afterend', '<button type="button" class="btn quiet" id="gateClose">나중에 할게요</button>');
    $('gateClose').addEventListener('click', () => show('app'));
    window.addEventListener('hashchange', () => { if (!$('gate').hidden) show('app'); });
    const step = gateStep = id => { for (const x of ['phoneForm', 'otpForm', 'joinForm']) $(x).hidden = x !== id; $('gateMsg').textContent = ''; $(id).querySelector('input')?.focus(); };
    let phone = '', sentAt = 0;
    const run = async (form, message, fn) => { const b = form.querySelector('[type=submit]'); b.disabled = true; $('gateMsg').textContent = message; try { await fn(); } catch (e) { $('gateMsg').textContent = errText(e); } finally { b.disabled = false; } };
    $('phoneIn').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 11); e.target.value = d.replace(/^(\d{3})(\d{0,4})(\d{0,4}).*/, (m, a, b, c) => [a, b, c].filter(Boolean).join('-')); });
    $('phoneForm').addEventListener('submit', e => {
      e.preventDefault();
      const d = $('phoneIn').value.replace(/\D/g, '');
      if (!/^01[016789]\d{7,8}$/.test(d)) { $('gateMsg').textContent = '휴대폰 번호를 확인해 주세요.'; return; }
      const next = '+82' + d.slice(1);
      if (next === phone && Date.now() - sentAt < 60000) { step('otpForm'); $('gateMsg').textContent = '방금 보낸 인증번호를 넣어 주세요.'; return; }
      run(e.target, '문자를 보내고 있어요…', async () => { await authCall('otp', { phone: next, create_user: true }); phone = next; sentAt = Date.now(); $('otpTo').textContent = $('phoneIn').value + '로 보낸 번호를 넣어 주세요.'; $('otpIn').value = ''; step('otpForm'); });
    });
    $('otpBack').addEventListener('click', () => step('phoneForm'));
    $('otpForm').addEventListener('submit', e => {
      e.preventDefault();
      const token = $('otpIn').value.replace(/\D/g, '');
      if (token.length !== 6) { $('gateMsg').textContent = '6자리를 넣어 주세요.'; return; }
      run(e.target, '확인하고 있어요…', async () => {
        saveSession(await authCall('verify', { phone, token, type: 'sms' }));
        const me = await api('me');
        if (!me.joined) return step('joinForm');
        $('gateMsg').textContent = ''; await enterAs(me);
      });
    });
    $('joinForm').addEventListener('submit', e => {
      e.preventDefault();
      const nickname = $('nickIn').value.trim();
      if (nickname.length < 2) { $('gateMsg').textContent = '별명을 두 글자 이상 적어 주세요.'; return; }
      if (!$('agreeIn').checked) { $('gateMsg').textContent = '동의에 체크해 주세요.'; return; }
      run(e.target, '가입하고 있어요…', async () => { await api('join', { nickname, agree: true }); ls.set('tw-nick', nickname); const me = await api('me'); $('gateMsg').textContent = ''; await enterAs(me); });
    });
  }
  async function openJoin() {
    if (!PHONE_MODE) return;
    if (!gateStep) buildGate();
    try { sessionStorage.setItem('tw-q', $('q')?.value || ''); } catch (e) {} // 가입 뒤 같은 검색을 다시 보여 준다
    show('gate'); window.scrollTo(0, 0);
    gateStep('phoneForm');
    if (!state.token) return;
    try { const me = await api('me'); if (me.joined) return enterAs(me); gateStep('joinForm'); } // 인증만 하고 가입을 안 마친 경우
    catch (e) { $('gateMsg').textContent = errText(e); }
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-join]')) openJoin(); });
  // ---- 회원의 더보기 화면과 관리자의 회원 관리 ----
  function accountCard() {
    return `<section class="card2"><h3>내 계정</h3><p class="sub">${h(ls.get('tw-nick-account') || '회원')}님으로 이용 중이에요.</p><div class="row"><button type="button" class="btn" data-account="logout">로그아웃</button><button type="button" class="btn quiet" data-account="leave">탈퇴</button></div></section>`;
  }
  function joinCard() {
    if (state.token && ls.get('tw-nick-account')) return accountCard();
    return `<section class="card2"><h3>승률 보기</h3>${PHONE_MODE ? '<p class="sub">휴대폰 번호로 가입하면 선수별 예선 통과·입상 승률을 볼 수 있어요.</p><button type="button" class="btn primary big" data-join>가입하고 승률 보기</button>' : '<p class="sub">가입하면 승률을 볼 수 있게 준비하고 있어요.</p>'}</section>`;
  }
  function memberMore() {
    $('more').innerHTML = `<h2>더보기</h2>${joinCard()}
      <details class="card2"><summary>운영진 로그인</summary><form id="operatorLogin" class="form"><p class="sub">부수 판정과 접수 명단 검사는 운영진만 써요. 받은 코드를 넣어 주세요.</p><label class="field"><span>운영 코드</span><input type="password" name="access" required maxlength="128" autocomplete="off" autocapitalize="characters"></label><button class="btn primary" type="submit">운영 화면 열기</button><p role="status" class="msg"></p></form></details>`;
    $('operatorLogin').addEventListener('submit', operatorLogin);
  }
  async function operatorLogin(e) {
    e.preventDefault();
    const form = e.currentTarget, button = form.querySelector('button'), msg = form.querySelector('[role=status]');
    const code = form.elements.access.value.replace(/\s+/g, '').toUpperCase(); if (!code) return;
    button.disabled = true; msg.textContent = '확인하고 있어요…';
    try {
      const r = await api('hello', { code });
      for (const k of ['tw-token', 'tw-refresh', 'tw-staff', 'tw-nick-account']) ls.del(k);
      ls.set('tw-code', code); ls.set('tw-admin', r.admin ? '1' : '0');
      await idbClear(); location.reload();
    } catch (err) { msg.textContent = errText(err); button.disabled = false; }
  }
  const ROLE = { member: '회원', staff: '운영진', blocked: '차단' };
  async function loadMembers() {
    const out = $('memberOut'); if (!out) return;
    try {
      const { members } = await api('members_list'); if (out !== $('memberOut')) return;
      const act = (m, role, label) => `<button type="button" class="btn" data-role="${role}" data-user="${h(m.user_id)}">${label}</button>`;
      out.innerHTML = members.length ? '<ul class="disputes">' + members.map(m => `<li><p class="by"><b>${h(m.nickname)}</b> · ${when(m.created_at)} · ${ROLE[m.role] || ''}</p><div class="row">${m.role === 'staff' ? act(m, 'member', '운영진 해제') : m.role === 'blocked' ? act(m, 'member', '차단 해제') : act(m, 'staff', '운영진 승인')}${m.role !== 'blocked' ? act(m, 'blocked', '차단') : ''}</div></li>`).join('') + '</ul>' : '<p class="sub">가입한 회원이 없어요.</p>';
    } catch (e) { if (out === $('memberOut')) out.innerHTML = `<p class="sub">${h(errText(e))}</p>`; }
  }
  $('more').addEventListener('click', async e => {
    const r = e.target.closest('[data-role]');
    if (r) { r.disabled = true; try { await api('member_decide', { user_id: r.dataset.user, role: r.dataset.role }); loadMembers(); } catch (err) { r.disabled = false; r.textContent = errText(err); } return; }
    const a = e.target.closest('[data-account]'); if (!a) return;
    if (a.dataset.account === 'logout') return logout();
    if (!a.dataset.sure) { a.dataset.sure = '1'; a.textContent = '한 번 더 누르면 탈퇴해요'; return; }
    a.disabled = true;
    try { await api('leave'); await logout(); } catch (err) { a.disabled = false; a.textContent = errText(err); }
  });

  // ---- 시작 ----
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (/KAKAOTALK/i.test(navigator.userAgent || '')) $('kakao').hidden = false;
  if (!PHONE_MODE) state.token = '';
  start();
})();
