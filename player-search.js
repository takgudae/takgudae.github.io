// 선수 검색에서 같은 이름은 최근 1년 본선 경기 수, 출전 대회 수, 최근 출전일 순으로 정렬한다.
function searchPlayerGroups(people, tours, query, render, limit) {
  const now = new Date(Date.now() + 9 * 3600000);
  const today = now.toISOString().slice(0, 10);
  now.setUTCFullYear(now.getUTCFullYear() - 1);
  const since = now.toISOString().slice(0, 10);
  const recent = day => day >= since && day <= today;
  const groups = new Map();
  for (const p of people) {
    if (!p.n.includes(query)) continue;
    if (!groups.has(p.n)) groups.set(p.n, []);
    const dates = p.tourDays || [...new Set(p.t.map(r => r[0]))].map(id => tours[id]?.d);
    const days = dates.filter(recent).sort();
    const games = (p.matchDays || []).reduce((n, [day, count]) => n + (recent(day) ? count : 0), 0);
    groups.get(p.n).push({p, games, events: days.length, last: days.at(-1) || ''});
  }
  const names = [...groups.keys()].sort((a,b) => Number(b===query)-Number(a===query) || a.localeCompare(b,'ko')).slice(0,limit);
  const cards = names.map(name => {
    const group = groups.get(name).sort((a,b) => b.games-a.games || b.events-a.events || b.last.localeCompare(a.last) || a.p.o.join().localeCompare(b.p.o.join(),'ko'));
    const [first,...others] = group;
    return render(first.p) + (others.length ? `<details class="player-more"><summary>동명이인 더보기 (${others.length}명)</summary>${others.map(x=>render(x.p)).join('')}</details>` : '');
  });
  return {html:cards.join(''), count:names.length};
}
function finalsRate(p) {
  const st=p.st;
  if (!st?.games) return '';
  const labels = {airping:'에어핑', tagro:'타그로코리아', iping:'아이핑', ttplay:'뉴티티플레이', superstar:'슈퍼스타탁구', mytt:'마이티티'};
  const sources = (st.sources || ['airping']).map(key => labels[key]).filter(Boolean);
  return `<div class="perf"><div class="perf-nums"><div><span>최근 2년 본선 승률</span><b>${Math.round(100*st.wins/st.games)}%</b><small>${st.wins}승 ${st.games-st.wins}패 · 단식·복식</small><small>${sources.join(' · ')}</small></div></div></div>`;
}
