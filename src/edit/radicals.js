// 부수·획수로 한자 찾기. 화면(DOM)을 모른다. 자료는 public/hanja/radicals.txt(Unicode Han Database, Unicode License V3)
// 부수 이름은 흔히 부르는 이름이고, 괄호 안은 변·방 자리에서 바뀐 꼴이다. 1번부터 214번까지 차례대로 적는다.
const NAMES = `한 일|뚫을 곤|점 주|삐침 별|새 을|갈고리 궐
두 이|돼지해머리|사람 인(亻)|어진사람 인|들 입|여덟 팔|멀 경|민갓머리|이수변|안석 궤|위터진입구|칼 도(刂)|힘 력|쌀 포|비수 비|터진입구|터진에운담|열 십|점 복|병부 절(㔾)|민엄호|마늘모|또 우
입 구|큰입구|흙 토|선비 사|뒤져올 치|천천히걸을 쇠|저녁 석|큰 대|계집 녀|아들 자|갓머리|마디 촌|작을 소|절름발이 왕|주검 시|왼손 좌|메 산|개미허리(川)|장인 공|몸 기|수건 건|방패 간|작을 요|엄호|민책받침|스물입발|주살 익|활 궁|튼가로왈(彑)|터럭 삼|두인변
마음 심(忄㣺)|창 과|지게 호|손 수(扌)|지탱할 지|등글월문(攵)|글월 문|말 두|도끼 근|모 방|없을 무(旡)|날 일|가로 왈|달 월|나무 목|하품 흠|그칠 지|죽을사변(歺)|갖은등글월문|말 무(母)|견줄 비|터럭 모|각시 씨|기운 기|물 수(氵氺)|불 화(灬)|손톱 조(爫)|아비 부|점괘 효|장수장변|조각 편|어금니 아|소 우(牜)|개 견(犭)
검을 현|구슬 옥(王)|오이 과|기와 와|달 감|날 생|쓸 용|밭 전|필 필|병질엄|필발머리|흰 백|가죽 피|그릇 명|눈 목|창 모|화살 시|돌 석|보일 시(礻)|짐승발자국 유|벼 화|구멍 혈|설 립
대 죽|쌀 미|실 사|장군 부|그물 망(罒)|양 양|깃 우|늙을 로(耂)|말이을 이|쟁기 뢰|귀 이|붓 율|고기 육(月)|신하 신|스스로 자|이를 지|절구 구|혀 설|어그러질 천|배 주|괘이름 간|빛 색|풀 초(艹)|범호엄|벌레 충|피 혈|다닐 행|옷 의(衤)|덮을 아(覀)
볼 견|뿔 각|말씀 언|골 곡|콩 두|돼지 시|갖은돼지시변|조개 패|붉을 적|달릴 주|발 족|몸 신|수레 거|매울 신|별 진|책받침(辶)|고을 읍(阝)|닭 유|분별할 변|마을 리
쇠 금|길 장|문 문|언덕 부(阝)|미칠 이|새 추|비 우|푸를 청|아닐 비
낯 면|가죽 혁|다룸가죽 위|부추 구|소리 음|머리 혈|바람 풍|날 비|밥 식|머리 수|향기 향
말 마|뼈 골|높을 고|터럭발|싸울 투|술이름 창|솥 력|귀신 귀
물고기 어|새 조|소금밭 로|사슴 록|보리 맥|삼 마
누를 황|기장 서|검을 흑|바느질할 치
맹꽁이 맹|솥 정|북 고|쥐 서
코 비|가지런할 제
이 치
용 룡|거북 귀
피리 약`.split('\n').flatMap((line, i) => line.split('|').map((name) => ({ name, strokes: i + 1 })));

export class Radicals {
  constructor(text) {
    this.lines = []; this.of = new Map(); this.list = [];
    for (const line of text.split(/\r?\n/)) { // 윈도우에서 받은 저장소는 자료의 줄 끝이 CRLF다
      if (!line || line[0] === '#') continue;
      const [no, rest, total, chars] = line.split('\t');
      if (no === '@') { this.list = [...rest].map((h, i) => ({ no: i + 1, h, ...NAMES[i] })); continue; }
      const l = { no: Number(no), rest: Number(rest), total: total.split(',').map(Number), chars: [...chars] };
      this.lines.push(l);
      for (const c of l.chars) (this.of.get(c) || this.of.set(c, []).get(c)).push(l.no);
    }
  }
  /** 부수 고르기: 이름 '물 수', 꼴 '氵', 획수 '4획', 또는 그 부수에 든 한자 '江' */
  find(q) {
    const want = q.replace(/\s/g, '');
    if (!want) return this.list;
    const n = /^(\d+)획?$/.exec(want);
    if (n) return this.list.filter((r) => r.strokes === Number(n[1]));
    const hit = this.list.filter((r) => r.h === want || r.name.replace(/\s/g, '').includes(want));
    return hit.length || [...want].length > 1 ? hit : this.list.filter((r) => this.of.get(want)?.includes(r.no));
  }
  /** 찾은 것 가운데 먼저 고를 하나: 이름이 꼭 맞는 것('갓머리'면 '민갓머리'보다 '갓머리'), 없으면 맨 앞 */
  best(q) {
    const want = q.replace(/\s/g, ''), list = this.find(q);
    return list.find((r) => r.h === want || r.name.replace(/\(.*|\s/g, '') === want) || list[0] || null;
  }
  /** no: 부수 번호(없으면 모두), strokes: 획수(없으면 모두), by: 'rest' 부수를 뺀 획수 | 'total' 모두 센 획수 → [{ n: 획수, chars }] */
  search({ no = 0, strokes = null, by = 'rest' }) {
    const out = new Map();
    if (!no && strokes == null) return [];
    for (const l of this.lines) {
      if (no && l.no !== no) continue;
      const counts = by === 'total' ? l.total : [l.rest];
      if (strokes != null && !counts.includes(strokes)) continue;
      const n = strokes ?? counts[0], set = out.get(n) || out.set(n, new Set()).get(n);
      for (const c of l.chars) set.add(c);
    }
    return [...out].sort((a, b) => a[0] - b[0]).map(([n, set]) => ({ n, chars: [...set] }));
  }
}
