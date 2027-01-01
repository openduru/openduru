// 조사와 어미의 이음새. 어절을 "낱말 + 조사", "어간 + 어미"로 나눌 때 뒷부분이 우리말로 이어지는지 본다.
// 갈래(kind): v 움직씨, a 그림씨, x 둘 다(있다·없다), c '이다', p '-았/었-·-겠-' 뒤. 받침은 'ㄴ다'처럼 자모로 앞에 떼어 적는다.
import { finalOf, isSyl, withFinal } from './hangul.js';

const set = (s) => new Set(s.trim().split(/\s+/));

// ── 조사 ──
const J_CLOSED = set('은 을 이 과 으로 으로서 으로써 으로부터 으로는 으로도 으로만 이나 이나마 이란 이랑 이며 이라도 이라야 이든 이든지 이든가 이라든지 이라든가 이야 이야말로 이여 이시여 아 은커녕 을랑 일랑 이고');
const J_OPEN = set('는 를 가 와 여 야 나 나마 란 랑 며 라도 라야 든 든지 든가 라든지 라든가 야말로 시여 는커녕 고');
const J_L = set('로 로서 로써 로부터 로는 로도 로만'); // 받침이 없거나 ㄹ
const J_ANY = set(`의 에 에서 에게 에게서 에게로 께 께서 께서는 한테 한테서 더러 보고 도 만 까지 부터 마저 조차 밖에 뿐 처럼 같이 만큼 만치 보다 대로 마다 하고 에다 에다가 에서부터 에서는 에서도 에서만 에는 에도 에만 에의
  에서의 에게는 에게도 에게만 커녕 서 서는 서도 서부터 따라 치고 치고는 깨나 마냥 이라고 라고 이라는 라는 이라 요 인즉 엔 에선 에겐 한텐 께선 들 이나 토록 즈음 쯤 말고 말고는 하며 하고는 하고도 마는 만은 만도 만이라도 이라고는 라고는 이라면 라면 등 `);
const J_END = set('은 는 이 가 을 를 의 아 야 여 과 와 이고 고'); // 뒤에 다른 조사가 오지 않는 것
const J_AFTER = set(`은 는 도 만 의 까지 부터 조차 마저 밖에 이나 나 라도 이라도 이나마 나마 요 야 이야 만큼 처럼 보다 대로 이 가 을 를 뿐 서 다가 과 와 로 으로 이란 란 이라는 라는 이라고 라고 커녕 는커녕 은커녕 만은 만이 만을 만도 만의 까지의 까지는 까지도 까지만 부터는 부터가 부터의 부터라도 뿐만 뿐이 하고 이며 며 이든 든 이든지 든지 야말로 이야말로 에 에서 에게 들 하여 하는`);
const L_ONLY = /^(로|로서|로써|로부터|로는|로도|로만)$/;

/** 앞 글자(prev) 뒤에 조사들이 이어지는가. 차례가 어긋나거나 받침에 맞지 않으면 false */
export function josa(r, prev, depth = 0) {
  if (!r) return true;
  const f = finalOf(prev), closed = isSyl(prev) ? !!f : null;
  for (let n = Math.min(r.length, 5); n > 0; n--) {
    const j = r.slice(0, n), ok = J_ANY.has(j) || (closed !== false && J_CLOSED.has(j) && !(f === 'ㄹ' && /^으로/.test(j))) || (closed !== true && J_OPEN.has(j)) || (J_L.has(j) && (closed !== true || f === 'ㄹ'));
    if (!ok || (depth && !J_AFTER.has(j) && !L_ONLY.test(j))) continue;
    if (n === r.length) return true;
    if (J_END.has(j) || depth > 2) continue;
    if (josa(r.slice(n), r[n - 1], depth + 1)) return true;
  }
  return copula(r, prev);
}

// ── 어미 ──
// 그대로 붙는 어미(어느 갈래에나)
const B = set(`고 고는 고도 고만 고서 고서는 고서도 고선 고요 고자 고야 고말고 곤 거나 거든 거든요 거늘 거니 거니와 건 건대 건만 건마는 걸랑 게 게끔 게나 게도 게는 게요 겐 구나 구려 구먼 구만 군 군요 네 네요 네만 니 냐 냐고 냐는 냐며 냐면 냐니까 냔
  다 다가 다가는 다가도 다간 다시피 다마다 더니 더니만 더라 더라고 더라고요 더라도 더라면 더라니 더라니까 더라며 더구나 더구만 더구먼 더군 더군요 더냐 던 던가 던가요 던데 던데요 던데도 던지 던걸 던걸요 던바 던들 도록 도록은 도록까지 되 든 든가 든지 듯 듯이 듯한 듯하다 디 데 데요 답
  지 지가 지는 지도 지를 지만 지만은 지마는 지요 진 질 죠 소 소서 노라 노라고 노라면 노라니 길래 기에 거라 거들랑 잖아 잖아요 잖니 잖습니까 지라도 거나말거나 구`);
const B_V = set(`는 는데 는데요 는데도 는지 는지요 는가 는가요 는걸 는걸요 는구나 는구려 는구먼 는구만 는군 는군요 는바 는지라 느냐 느냐고 느냐는 느냐며 느냐면 느뇨 느니 느라 느라고 느라면 느니만 느니만큼 느니라 나 나요 나이까 나이다 나니 누나 노니
  자 자고 자고요 자꾸나 자마자 자는 자면 자면서 자며 자니 자니까 자던 자네 자지 잔 잔다 잘 재 재요 라 래요 는고 는다손 더이다 게시리 세 세나`);
const DA = set(`다고 다고요 다고는 다고도 다고만 다는 다는데 다는데요 다는데도 다는지 다는군 다는군요 다던 다던데 다던가 다던지 다며 다면 다면서 다면서도 다면야 다면은 다니 다니까 다니까요 다네 다네요 다나 다느니 다더라 다더니 다더군 다더군요 다더라고 다든지 다든가 다지 다지만 다지요 다죠 다거나 다기에 다기보다 다기보다는 다기보단 다기엔 다길래
  단 단다 단들 담 답니다 답니까 답디다 답시고 달까 달지 달지라도 대 대요 대도 대서 대니 대니까 대는 대는데 대지 대지만 댄다 댔다 댔는데 댔어 댔어요 댔지 댔지만 다오 다만 다마는 다손 다해도 다하더라도 다고까지 단대`);
// '으' 꼴에 붙는 어미
const U = set(`면 면은 면서 면서도 면서부터 면서까지 며 며는 면야 니 니까 니까요 니까는 니깐 니라 나 나마 냐 냐고 냐는 냐며 되 라 라고 라고요 라는 라는데 라며 라면 라면서 라니 라니까 라니까요 라든지 라던 라더니 라더라 라지 라지만 라거나 락 란 란다 랍니다 랍니까 래 래요 랬다 랬어 랬는데
  러 러는 러도 려 려고 려고요 려고는 려고도 려고만 려는 려는데 려는지 려면 려면은 려거든 려나 려나요 려니 려니와 려다 려다가 려다가도 려던 려던데 려든 려도 려마 려무나 려야 려기에 려기보다 련 련다 련만 련마는 렴 렵니까 렵니다 렸다 렷다 리 리니 리다 리라 리라고 리라는 리까 리만큼 리오 리만치 마 마고 매 므로 므로써 서 세 세나 소서 사 오 오니 오나 오며 외다 와 우 이 시라
  ㄴ ㄴ가 ㄴ가요 ㄴ가를 ㄴ감 ㄴ걸 ㄴ걸요 ㄴ데 ㄴ데요 ㄴ데도 ㄴ뎁쇼 ㄴ들 ㄴ바 ㄴ즉 ㄴ즉슨 ㄴ지 ㄴ지라 ㄴ지요 ㄴ고 ㄴ커녕
  ㄹ ㄹ거나 ㄹ걸 ㄹ걸요 ㄹ게 ㄹ게요 ㄹ까 ㄹ까요 ㄹ까봐 ㄹ꼬 ㄹ는지 ㄹ는지요 ㄹ라 ㄹ라고 ㄹ라치면 ㄹ락 ㄹ래 ㄹ래요 ㄹ래도 ㄹ망정 ㄹ뿐더러 ㄹ세 ㄹ세라 ㄹ수록 ㄹ쏘냐 ㄹ쏜가 ㄹ지 ㄹ지요 ㄹ지니 ㄹ지라 ㄹ지라도 ㄹ지며 ㄹ지언정 ㄹ지어다 ㄹ진대 ㄹ진저 ㄹ텐데 ㄹ테니
  ㅁ ㅁ에도 ㅁ세 ㅂ니까 ㅂ니다 ㅂ니다만 ㅂ디까 ㅂ디다 ㅂ시다 ㅂ시오 ㅂ쇼 ㅂ죠 ㅂ지요 십시오 십시다 세요 셔요 시압 십니다 십니까`);
const NDA = set(`ㄴ다 ㄴ다고 ㄴ다고요 ㄴ다고는 ㄴ다고도 ㄴ다는 ㄴ다는데 ㄴ다는지 ㄴ다던 ㄴ다던데 ㄴ다던가 ㄴ다던지 ㄴ다며 ㄴ다면 ㄴ다면서 ㄴ다면야 ㄴ다면은 ㄴ다니 ㄴ다니까 ㄴ다네 ㄴ다네요 ㄴ다나 ㄴ다느니 ㄴ다더라 ㄴ다더니 ㄴ다더군요 ㄴ다든지 ㄴ다든가 ㄴ다지 ㄴ다지만 ㄴ다지요 ㄴ다거나 ㄴ다기에 ㄴ다기보다 ㄴ다기보다는 ㄴ다길래 ㄴ다만 ㄴ다마는 ㄴ단 ㄴ단다 ㄴ담 ㄴ답니다 ㄴ답니까 ㄴ답시고 ㄴ달까 ㄴ달지 ㄴ대 ㄴ대요 ㄴ대도 ㄴ대서 ㄴ대니까 ㄴ대는데 ㄴ대지만 ㄴ댔다 ㄴ댔어 ㄴ다오 ㄴ다손 ㄴ다해도`);
// '아/어' 꼴에 붙는 어미
const A = set(`도 도요 서 서는 서도 서만 서야 서요 서인지 서든지 선 선지 야 야만 야만이 야지 야지요 야죠 야지만 야겠다 야겠다고 야겠다는 야겠어 야겠어요 야겠네 야겠네요 야겠지 야겠지만 야겠는데 야겠습니다 야겠군 야겠죠 야겠고 야겠으니 야할 요 요만 라 라고 라도 라면 라야 라는 다 다가 다가는 다가도 지이다 까지 부터`);
const TOPIC = set('는 도 만 은 요 야 까지 부터 들 서'); // 이어지는 어미 뒤에 붙는 도움토
const ASK = /(지|가|까|나|냐)$/; // 물음 꼴은 이름씨처럼 조사를 받는다(하는지를, 할까에)
const COP = set(`다 며 면 면서 면서도 면야 고 고는 고도 고요 고서 고자 지 지만 지요 지는 지도 지가 지마는 죠 거나 거든 거든요 건 건만 네 네요 군 군요 구나 구먼 구만 던 던가 던데 던지 더라 더니 더라도 더군 더군요 더라고요 더라면 든 든지 든가 니 니까 니까요 니깐 니만큼 냐 냐고 냐는 냐며 냔 나 나마 므로 되 자 게 듯 듯이 다가 다마는 다만 디 길래 기에 도록 데 데요
  라 라고 라고요 라고는 라고도 라고만 라고까지 라는 라는데 라는데도 라는지 라던 라던데 라던가 라며 라면 라면서 라면서도 라면야 라면은 라니 라니까 라니까요 라네 라네요 라나 라느니 라더라 라더니 라든지 라든가 라지 라지만 라지요 라거나 라기보다 라기보다는 라기보단 라기에 라기에는 라기엔 라길래 라서 라서요 라서인지 라도 라도요 라야 라야만 라오 라손 라해도 라하더라도 란 란다 란다고 랄 랄까 랄지 랄지라도 람 랍니다 랍니까 랍시고 래 래요 래도 래서 랬다 랬어 랬는데
  로구나 로군 로다 로되 로서 올시다 옵니다 외다 요 야 어요 어 에요 예요 어서 어서요 어서인지 어도 어야 어야만 어야지 어야죠 여 여서 여서요 여도 여야 여야만 여야지 여요 시여 십니다 십니까 세요 셔요 십시오`);
const PASTISH = set(`습니다 습니까 습니다만 습디다 습디까 습지요 습죠 으나 으니 으니까 으니까요 으니깐 으면 으면서 으면서도 으며 으므로 으리 으리라 으리라고 으리라는 으려니 으려나 으려면 으려고 으랴 으련만 으되 으매 을 을까 을까요 을지 을지도 을지라도 을지언정 을망정 을걸 을걸요 을수록 을래 을텐데 을테니 을뿐더러 음 음에도 음직한 는데 는데요 는데도 는지 는지요 는지라 는가 는가요 는걸 는걸요 는바 느냐 느냐고 느냐는 느냐며 느니 느니라 나 나요 던 어 어도 어서 어야 어야만 어야지 어야지요 어야죠 어요 어라`);
const has = (s, r) => s.has(r);
const compat = (c, f) => f + c;

/** 이름씨 꼴이 된 뒤(-기, -음, -는지…)에 조사가 이어지는가 */
const nominal = (r, prev) => josa(r, prev);

/**
 * 어미 r이 이어지는가. type: 0 어간 그대로, 1 '으' 꼴, 2 '아/어' 꼴. kind: v a x c p.
 * open: 어간이 받침 없이 끝나는가(-ㄴ다/-는다, -ㅂ니다/-습니다를 가른다). prev: 어간의 마지막 글자.
 */
export function ending(r, type, kind, open, prev, depth = 0) {
  if (depth > 5) return false;
  const verb = kind === 'v' || kind === 'x', adj = kind === 'a' || kind === 'x', past = kind === 'p';
  if (type === 0) {
    if (!r) return false;
    if (B.has(r) || (kind !== 'v' && DA.has(r)) || ((verb || past) && B_V.has(r) && (verb || !/^[자라재잔잘세게]/.test(r)))) return true;
    if (past && PASTISH.has(r)) return true;
    if (!open && /^습(니다|니까|니다만|디다|디까|죠|지요)$/.test(r)) return true;
    if (verb && !open && r[0] === '는' && (NDA.has('ㄴ' + r.slice(1)))) return true;
    if (verb && !open && r.startsWith('는') && r.length > 1 && NDA.has('ㄴ' + r.slice(1))) return true;
    if (r[0] === '겠') return ending(r.slice(1), 0, 'p', false, '겠', depth + 1);
    if (r[0] === '기') return nominal(r.slice(1), '기') || /^(는커녕|때문|까지)/.test(r.slice(1));
    if (past && (r[0] === '었' || r[0] === '겠')) return ending(r.slice(1), 0, 'p', false, r[0], depth + 1);
    if (past && r[0] === '음') return nominal(r.slice(1), '음');
    if ((past || verb) && /^(는지|는가|느냐|나|을지|을까|는데)/.test(r)) { const m = /^(는지|는가|느냐|나|을지|을까|는데)/.exec(r)[0]; if ((ASK.test(m) || m === '는데') && nominal(r.slice(m.length), m.at(-1))) return true; }
    if (/^(던가|던지|든지|든가|냐)/.test(r)) { const n = r[0] === '냐' ? 1 : 2; if (nominal(r.slice(n), r[n - 1])) return true; }
    if (adj && /^은가|^은지/.test(r) && nominal(r.slice(2), r[1])) return true;
    if (/^(시|신|실|심|십|셔|셨|세)/.test(r) && past) return false;
    for (const t of [1, 2]) if (r.length > t && B.has(r.slice(0, -t)) && TOPIC.has(r.slice(-t)) && /[고지게도록면서니다]$/.test(r.slice(0, -t))) return true;
    return false;
  }
  if (type === 1) {
    if (!r) return false;
    if (U.has(r)) return true;
    if (verb && open && NDA.has(r)) return true;
    if (r[0] === 'ㅁ' || r[0] === '음') return nominal(r.slice(1), '음');
    // 높임의 '-시-'
    if (r[0] === '시') { const q = r.slice(1); return ending(q, 0, kind, true, '시', depth + 1) || ending(q, 1, kind, true, '시', depth + 1) || /^(어|어요|어서|어도|어야|었.*|옵.*|와요)$/.test(q); }
    if (r[0] === '셔' || r[0] === '셨') return r[0] === '셔' ? r === '셔' || ending(r.slice(1), 2, kind, true, '셔', depth + 1) : ending(r.slice(1), 0, 'p', false, '셨', depth + 1);
    if ('신실심십'.includes(r[0])) return ending(finalOf(r[0]) + r.slice(1), 1, kind, true, '시', depth + 1);
    const m = /^(ㄴ가|ㄴ지|ㄹ까|ㄹ지|ㄹ는지|냐|ㄴ데|려는지|ㄴ다는지)/.exec(r);
    if (m && nominal(r.slice(m[0].length), m[0].at(-1))) return true;
    for (const t of [1, 2]) if (r.length > t && U.has(r.slice(0, -t)) && TOPIC.has(r.slice(-t)) && /(면|서|며|니까|려고|러|나)$/.test(r.slice(0, -t))) return true;
    return false;
  }
  if (!r || (r === '는' && prev === '여')) return true;
  if (r[0] === 'ㅆ') return ending(r.slice(1), 0, 'p', false, '았', depth + 1);
  if (A.has(r)) return true;
  if (r.startsWith('야겠')) return ending(r.slice(2), 0, 'p', false, '겠', depth + 1);
  if (r.startsWith('야하') || r.startsWith('야한') || r.startsWith('야할')) return false;
  return r.length > 1 && A.has(r.slice(0, -1)) && TOPIC.has(r.at(-1)) && /[서도다]$/.test(r.slice(0, -1));
}

/** '이다'의 활용. prev가 받침 없이 끝나면 '이'를 줄일 수 있다(학교다, 친구예요) */
export function copula(r, prev) {
  const body = (q, dropped) => {
    if (COP.has(q)) return !(dropped && /^(어|어요|어서|에요|어도|어야|야말로)$/.test(q)) && !(dropped === false && /^(여|여서|여요|여도|여야|예요)$/.test(q));
    if (q[0] === '기') return nominal(q.slice(1), '기');
    if (q[0] === '었' || q[0] === '였') return (q[0] === '였') === (dropped === true) && ending(q.slice(1), 0, 'p', false, q[0]);
    if (q[0] === '겠') return ending(q.slice(1), 0, 'p', false, '겠');
    if (/^(ㄴ|ㄹ|ㅁ|ㅂ)/.test(q)) return ending(q, 1, 'c', true, '이');
    if ('시신실심십셨셔'.includes(q[0])) return ending(q, 1, 'c', true, '이');
    if (/^(냐|든지|든가|던지|던가|라는지)/.test(q)) { const n = q[0] === '냐' ? 1 : q.startsWith('라') ? 3 : 2; return nominal(q.slice(n), q[n - 1]); }
    return false;
  };
  const f = finalOf(r[0] || '');
  if (r[0] === '이' && r.length > 1 && body(r.slice(1), false)) return true;
  if (r === '이') return true;
  if (r[0] && withFinal(r[0], '') === '이' && f) return body(compat(r.slice(1), f), false);
  if (isSyl(prev) && !finalOf(prev)) return body(r, true);
  return !isSyl(prev) && (body(r, true) || body(r, false));
}
