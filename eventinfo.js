// 대회 한 줄에 보여 줄 정보: 대회 구분(오픈·지역·구장)과 장소 이름
(root => {
  const LABEL = { open: '오픈대회', local: '지역대회', club: '구장·리그' };
  // "오픈기념", "오픈리그"의 오픈은 가게를 연다는 뜻이거나 리그라서 뺀다
  const OPEN = /오픈(?!\s*(기념|리그|이벤트))|\bopen\b/i;
  // 단체장·협회장 이름을 건 대회, 권역·시민 대회
  const OFFICIAL = /(시장|군수|구청장|도지사|지사|교육감|의장|체육회장|협회장|연합회장|위원장)\s*(기|배|컵)|협회장|연합회장|[시군구]\s*협회|시장배|공무원|[가-힣]권\s*(탁구|생활)|(시|군|구|도)민\s*(체육|탁구)|시장기|군수배/;
  const CLUB = /리그|게임|월례|정모|번개|모임|복불복|탁구장|탁구교실|탁구체육관|탁구클럽|클럽/;

  // organizer: 대회 사이트가 적어 둔 대회구분(아이핑: 전국오픈·시군구대회·구장오픈 등)
  function kindOf(x, organizer = '') {
    const title = String(x.title || '');
    if (OPEN.test(title)) return 'open';
    if (OFFICIAL.test(title)) return 'local';
    const o = String(organizer);
    if (/전국\s*오픈/.test(o)) return 'open';
    if (/시\s*군\s*구|시\s*도|지역|도\s*대회/.test(o)) return 'local';
    if (/구장|동호회|클럽/.test(o)) return 'club';
    if (/디비전/.test(title)) return '';
    if (CLUB.test(title)) return 'club';
    return (x.types || []).includes('오픈') ? 'open' : '';
  }

  // 장소 칸에 주소까지 길게 적힌 곳은 이름만 남긴다
  function shortPlace(raw) {
    let s = String(raw || '').replace(/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g, '').replace(/\s+/g, ' ').trim();
    const cut = s.replace(/\s*[(\[][^)\]]*((로|길)\s*\d|[시군구]\s|번지)[^)\]]*[)\]]?\s*$/, '')
      .replace(/\s+(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청[남북]|충[남북]|전라[남북]|전[남북]|경상[남북]|경[남북]|제주)(특별자치시|특별자치도|특별시|광역시|도|시)?\s+[가-힣]+(시|군|구)(\s.*)?$/, '').trim();
    if (cut.length >= 2) s = cut;
    return s.length > 44 ? s.slice(0, 43) + '…' : s;
  }

  const api = { LABEL, kindOf, shortPlace };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TW_EVENT = api;
})(typeof window !== 'undefined' ? window : this);
