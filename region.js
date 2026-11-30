// 대회의 지역(시·도, 강원 시·군) 알아내기. 원본마다 지역 칸이 제각각이라(시·도, 시·군, 동네 이름, 빈칸)
// 지역 칸 → 장소 → 대회 이름 순서로 읽는다. 알 수 없으면 빈 목록이다.
(root => {
  const PROVINCES = ['서울', '인천', '경기', '강원', '충북', '충남', '대전', '세종', '전북', '전남', '광주', '경북', '경남', '대구', '울산', '부산', '제주'];
  const GANGWON = ['춘천', '원주', '강릉', '동해', '태백', '속초', '삼척', '홍천', '횡성', '영월', '평창', '정선', '철원', '화천', '양구', '인제', '고성', '양양'];

  // 지역 칸에 통째로 적힌 시·도 이름
  const FULL = {
    서울: /^서울(특별시|시)?$/, 인천: /^인천(광역시|시)?$/, 경기: /^경기(도|북부|남부)?$/, 강원: /^강원(도|특별자치도)?$/,
    충북: /^(충북|충청북도)$/, 충남: /^(충남|충청남도)$/, 대전: /^대전(광역시|시)?$/, 세종: /^세종(특별자치시|시)?$/,
    전북: /^(전북(특별자치도)?|전라북도)$/, 전남: /^(전남|전라남도)$/, 광주: /^광주(광역시)?$/,
    경북: /^(경북|경상북도)$/, 경남: /^(경남|경상남도)$/, 대구: /^대구(광역시|시)?$/, 울산: /^울산(광역시|시)?$/, 부산: /^부산(광역시|시)?$/, 제주: /^제주(도|특별자치도|시)?$/
  };
  // 문장 속에서 찾는 시·도. "경기"(시합)와 "대전"(겨루기)은 뒤에 오는 말로 가른다.
  const IN_TEXT = {
    서울: /서울/, 인천: /인천/, 경기: /경기\s*(도|북부|남부|권)|[\[(,·\/]\s*경기\s*[\]),\-·\/]|^\s*경기\s/, 강원: /강원/,
    충북: /충북|충청북/, 충남: /충남|충청남/, 대전: /대전\s*(광역|시)|[\[(]\s*대전|^\s*대전\s/, 세종: /세종\s*(특별|시)/,
    전북: /전북|전라북/, 전남: /전남(?!광주)|전라남/, 광주: /광주(?!시)/, 경북: /경북|경상북/, 경남: /경남|경상남/,
    대구: /대구/, 울산: /울산/, 부산: /부산/, 제주: /제주/
  };
  const words = s => s.split(' ');
  // 이름만 나와도 그 지역으로 보는 시·군·구
  const CITY = {
    서울: words('종로 용산 성동 광진 동대문 중랑 성북 강북 도봉 노원 은평 서대문 마포 양천 구로 금천 영등포 동작 관악 서초 강남 송파 강동'),
    인천: words('부평 계양 미추홀 옹진 제물포 검단'),
    경기: words('수원 성남 의정부 안양 부천 광명 평택 동두천 안산 고양 과천 구리 남양주 오산 시흥 군포 의왕 하남 용인 파주 이천 안성 김포 화성 양주 포천 여주 연천 가평 양평 전곡 일산 분당 동탄'),
    강원: GANGWON.filter(c => c !== '고성' && c !== '동해'),
    충북: words('청주 충주 제천 보은 옥천 증평 진천 괴산 단양'),
    충남: words('천안 공주 보령 아산 서산 논산 계룡 당진 금산 서천 청양 홍성 태안'),
    전북: words('전주 군산 익산 정읍 남원 김제 완주 진안 무주 임실 순창 고창 부안'),
    전남: words('목포 여수 순천 나주 광양 담양 곡성 구례 고흥 보성 화순 장흥 강진 해남 영암 무안 함평 완도 신안'),
    경북: words('포항 김천 안동 구미 영주 영천 상주 문경 경산 의성 청송 영덕 청도 성주 칠곡 예천 봉화 울진 울릉'),
    경남: words('창원 진주 통영 김해 밀양 거제 양산 의령 함안 창녕 남해 하동 산청 함양 거창 합천 마산 진해'),
    부산: words('해운대 사하 동래 기장 사상 금정 연제 영도'),
    대구: words('달서 달성 군위'), 울산: words('울주'), 제주: words('서귀포')
  };
  // 보통 말과 겹쳐서 "시·군·구"가 붙었을 때만 보는 이름
  const SUFFIXED = {
    인천: words('연수구 남동구 강화군'), 강원: words('동해시'), 충북: words('음성군 영동군'), 충남: words('예산군 부여군'),
    전북: words('장수군'), 전남: words('영광군 장성군 진도군'), 경북: words('경주시 영양군 고령군'), 경남: words('사천시'),
    부산: words('수영구'), 대구: words('수성구'), 광주: words('광산구'), 대전: words('유성구 대덕구')
  };
  // 지역 칸에 통째로 적혔을 때만 믿는 동네·읍 이름 (아이핑 대회에 나온다)
  const SPOT = { 경기: words('소흘 송우 고읍 광사 선부 본오 단원 상록 용문 다산 광교 신곡'), 인천: words('강화'), 충남: words('예산'), 울산: words('범서 선바') };
  const cityRe = c => new RegExp(`(^|[^가-힣])${c}(?=$|[^가-힣]|시|군|구)|${c}(시|군)`);
  const CITY_RE = Object.entries(CITY).flatMap(([p, list]) => list.map(c => [p, c, cityRe(c)]));
  const SUFFIX_RE = Object.entries(SUFFIXED).flatMap(([p, list]) => list.map(c => [p, c.slice(0, -1), new RegExp(c)]));

  // 글 한 토막에서 지역 찾기
  function scan(text) {
    const s = String(text || ''), prov = new Set(), city = new Set();
    if (!s) return { prov, city };
    for (const [p, re] of Object.entries(IN_TEXT)) if (re.test(s)) prov.add(p);
    const named = new Set(prov);
    // "경기도 광주시"처럼 시·도가 적혀 있으면 다른 시·도의 시·군 이름은 따르지 않는다
    for (const [p, c, re] of [...CITY_RE, ...SUFFIX_RE]) if (re.test(s) && (!named.size || named.has(p))) { prov.add(p); if (p === '강원') city.add(c); }
    if (/(강원|^).{0,6}고성/.test(s) && prov.has('강원')) city.add('고성');
    if (named.has('강원')) for (const c of GANGWON) if (cityRe(c).test(s)) city.add(c);
    if (named.has('경기') && /광주시/.test(s)) prov.delete('광주');
    return { prov, city };
  }

  const memo = new Map(); // 지난 대회가 수천 건이라 한 번 읽은 것은 다시 읽지 않는다
  function areaOf(x) {
    const key = [x.region, x.city, x.place, x.title].join('|');
    let a = memo.get(key);
    if (!a) memo.set(key, a = readArea(x));
    return a;
  }
  function readArea(x) {
    const region = String(x.region || '').trim();
    const exact = PROVINCES.find(p => FULL[p].test(region));
    let found;
    const spot = Object.keys(SPOT).find(p => SPOT[p].includes(region));
    if (exact || spot) found = { prov: new Set([exact || spot]), city: new Set() };
    else {
      found = scan(region);
      if (!found.prov.size) found = scan(x.place);
      if (!found.prov.size) found = scan(x.title);
    }
    // 강원이면 시·군은 장소와 대회 이름에서도 찾는다
    if (found.prov.has('강원') && !found.city.size) {
      // 강원인 것을 알면 고성·동해처럼 다른 곳·보통 말과 겹치는 이름도 시·군으로 본다
      for (const t of [x.city, region, x.place, x.title]) { for (const c of GANGWON) if (cityRe(c).test(String(t || ''))) found.city.add(c); if (found.city.size) break; }
    }
    if (x.city && GANGWON.includes(x.city) && (found.prov.has('강원') || !found.prov.size)) { found.prov.add('강원'); found.city.add(x.city); }
    return { prov: [...found.prov], city: [...found.city] };
  }

  const api = { PROVINCES, GANGWON, UNKNOWN: '지역 미확인', areaOf,
    matches(x, pick) { if (!pick) return true; const a = areaOf(x); return pick === '지역 미확인' ? !a.prov.length : a.prov.includes(pick) || a.city.includes(pick); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TW_AREA = api;
})(typeof window !== 'undefined' ? window : this);
