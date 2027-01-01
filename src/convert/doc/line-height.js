// 워드가 '1줄'로 잡는 높이(글자 크기의 배). 글꼴 이름마다 워드 엔진으로 잰 값이다(2026-12-27).
// 한 줄에 '영문 [한글 [가나 [한자]]]|글꼴 이름들'. 적히지 않은 것은 앞의 값과 같다. 이름은 띄어쓰기 없이 소문자로 적는다.
const TABLE = `
1.3|#신명조,1hoonddukbokkir,1hoonjunglebookr,1hoonmakdaeyunpilr,1hoonsinamonr,1hoonsomsatangr,1훈떡볶이r,1훈막대연필r,1훈솜사탕r,1훈시나몬베이글r,1훈정글북r,210claytoyb,210claytoyl,210claytoyr,210danbalmeoriotf,210danbalmeoriotfbold,210danbalmeoriotflight,210danbalmeoriotfregular,210danbalmeorir,210europeyeohaengr,210단발머리otf,210단발머리otfbold,210단발머리otflight,210단발머리otfregular,210단발머리r,210유럽여행r,210클레이토이b,210클레이토이l,210클레이토이r,accchildrenfall,accchildrenheart,accchildrensky,acc어린이가을담은,acc어린이마음고운,acc어린이하늘맑은,batang,batangche,bizudgothic,bizudminchomedium,bizudpgothic,bizudpminchomedium,bizudpゴシック,bizudp明朝medium,bizudゴシック,bizud明朝medium,bookshelfsymbol7,dotum,dotumche,gulim,gulimche,gungsuh,gungsuhche,gyeonggititlebold,gyeonggititlelight,gyeonggititlemedium,gyeonggititlevbold,g마켓산스ttf,hcrbatangext,hcrbatangextb,hcrdotumext,hygothic-extra,hygothic-medium,hygraphic-medium,hygungso-bold,hyheadline-medium,hyhwpeq,hymyeongjo-extra,hypmokgak-bold,hypost-light,hypost-medium,hyshortsamul-medium,hysinmyeongjo-medium,hy견고딕,hy견명조,hy궁서b,hy그래픽m,hy목각파임b,hy신명조,hy얕은샘물m,hy엽서l,hy엽서m,hy중고딕,hy헤드라인m,kopubworld돋움체,kopubworld바탕체,kopub돋움체,kopub바탕체,leeseoyun,magicr,marlett,mingliu-extb,mingliu_hkscs-extb,mingliu_mscs-extb,msgothic,msmincho,msoutlook,mspgothic,mspmincho,msreferencespecialty,msuigothic,mtextra,newgulim,nsimsun,ownglypheuiyeonchae,pmingliu-extb,segoefluenticons,segoemdl2assets,simsun,simsun-extb,simsun-extg,sj아이스베이비,tempussansitc,theheart,the하트뿅,webdings,wingdings,wingdings2,wingdings3,zwadobef,宋体,新宋体,新細明體-extb,細明體-extb,細明體_hkscs-extb,細明體_mscs-extb,경기천년제목bold,경기천년제목light,경기천년제목medium,경기천년제목vbold,굴림,굴림체,궁서,궁서체,나눔휴먼ttf,돋움,돋움체,바탕,바탕체,새굴림,온글잎의연체,이서윤체,한양견고딕,한양신명조,한양중고딕,한컴바탕,함초롬돋움확장,함초롬바탕확장,함초롬바탕확장b,휴먼매직체,ｍｓゴシック,ｍｓ明朝,ｍｓｐゴシック,ｍｓｐ明朝
1.54|seoulhangangb,seoulhangangcb,seoulhangangcbl,seoulhangangceb,seoulhangangcl,seoulhangangcm,seoulhangangeb,seoulhangangl,seoulhangangm,seoulnamsanb,seoulnamsancb,seoulnamsancbl,seoulnamsanceb,seoulnamsancl,seoulnamsancm,seoulnamsaneb,seoulnamsanl,seoulnamsanm,seoulnamsanvert,서울남산장체b,서울남산장체bl,서울남산장체eb,서울남산장체l,서울남산장체m,서울남산체b,서울남산체eb,서울남산체l,서울남산체m,서울남산체vert,서울한강장체b,서울한강장체bl,서울한강장체eb,서울한강장체l,서울한강장체m,서울한강체b,서울한강체eb,서울한강체l,서울한강체m
1.5 1.5 1.5 1.3|gmarketsans,gmarketsansbold,gmarketsanslight,gmarketsansmedium,gmarketsansttfbold,gmarketsansttflight,gmarketsansttfmedium,g마켓산스,g마켓산스bold,g마켓산스light,g마켓산스medium,g마켓산스ttfbold,g마켓산스ttflight,g마켓산스ttfmedium,knpskkomi,nanumgothiclight,nanummyeongjo,nanummyeongjoextrabold,국립공원꼬미,나눔고딕light,나눔명조,나눔명조extrabold
1.3 1.3 1.3 1.36|a깜짝이야,a꼴통로봇,a꽃피는봄,a러브트리,a롱다리,a산들바람,a어린이날m,a예감좋은날,a흑백사진,gyeonggibatangbold,gyeonggibatangregular,koreanerinm,koreangjiyr,koreanhbsjr,koreankpnbr,koreanktlbr,koreanrbtrr,koreanrdrr,koreansdbrr,koreanygjer,경기천년바탕bold,경기천년바탕regular
1.44 1.44 1.44 1.3|nanumsquare_ac,nanumsquare_acbold,nanumsquare_acextrabold,nanumsquare_aclight,nanumsquareround,nanumsquareroundbold,nanumsquareroundextrabold,nanumsquareroundlight,nanumsquareroundregular,나눔스퀘어_ac,나눔스퀘어_acbold,나눔스퀘어_acextrabold,나눔스퀘어_aclight,나눔스퀘어라운드,나눔스퀘어라운드bold,나눔스퀘어라운드extrabold,나눔스퀘어라운드light,나눔스퀘어라운드regular
1.33 1.3|gadugi,leelawadeeui,leelawadeeuisemilight,lucidagrande,myriadpro,nirmalaui,nirmalauisemilight,segoeui,segoeuiblack,segoeuiemoji,segoeuihistoric,segoeuilight,segoeuisemibold,segoeuisemilight,segoeuisymbol,segoeuivariable
1.15 1.3|albany,arial,arialnarrow,arialunicodems,arimo,geneva,hancomeqn,helvetica,helveticaneue,liberationsans,liberationserif,mongolianbaiti,times,timesnewroman
1.22 1.3|calibri,calibrilight,candara,candaralight,carlito,constantia,corbel,corbellight,dejavusans,impact,mistral,msreferencesansserif,symbol,verdana
1.67 1.3 1.67|hpsimplifiedjpan,hpsimplifiedjpanlight,yugothic,yugothiclight,yugothicmedium,yumincho,yuminchodemibold,yumincholight,游ゴシック,游ゴシックlight,游ゴシックmedium,游明朝,游明朝demibold,游明朝light
1.56 1.56 1.56 1.3|hakgyoansimallimjangotfb,hakgyoansimallimjangotfr,hakgyoansimallimjangttfb,hakgyoansimallimjangttfr,kccdodamdodam,kcc도담도담체,thecoyly,thesleepy,the얌전해진언니,the졸리다,학교안심알림장otfb,학교안심알림장otfr,학교안심알림장ttfb,학교안심알림장ttfr
1.44 1.44 1.3|nanumsquareneo,nanumsquareneobold,nanumsquareneoextrabold,nanumsquareneoheavy,nanumsquareneolight,nanumsquareneoregular,nanumsquareneovariable,나눔스퀘어네오,나눔스퀘어네오bold,나눔스퀘어네오extrabold,나눔스퀘어네오heavy,나눔스퀘어네오light,나눔스퀘어네오regular,나눔스퀘어네오variable
1.67 1.67 1.67 1.3|nanumhumanttf,nanumhumanttfbold,nanumhumanttfextrabold,nanumhumanttfextralight,nanumhumanttfheavy,nanumhumanttflight,nanumhumanttfregular,나눔휴먼ttfbold,나눔휴먼ttfextrabold,나눔휴먼ttfextralight,나눔휴먼ttfheavy,나눔휴먼ttflight,나눔휴먼ttfregular
1.17 1.3|a-otfoutaikaishostd,a-otf欧体楷書std,bookmanoldstyle,cambria,consolas,gmarketsansttf,haansoftdotum,kopubbatang,kopubdotum,kopubworldbatang,kopubworlddotum,newjumja
1.43|kopubbatangbold,kopubbatanglight,kopubbatangmedium,kopubdotumbold,kopubdotumlight,kopubdotummedium,kopub돋움체bold,kopub돋움체light,kopub돋움체medium,kopub바탕체bold,kopub바탕체light,kopub바탕체medium
2.0|kopubworldbatangbold,kopubworldbatanglight,kopubworldbatangmedium,kopubworlddotumbold,kopubworlddotumlight,kopubworlddotummedium,kopubworld돋움체bold,kopubworld돋움체light,kopubworld돋움체medium,kopubworld바탕체bold,kopubworld바탕체light,kopubworld바탕체medium
1.5|nanumbarungothic,nanumbrushscript,nanumbrushscriptotf,nanumgothic,nanumgothicextrabold,nanumpenscript,나눔고딕,나눔고딕extrabold,나눔바른고딕,나눔손글씨붓,나눔손글씨붓otf,나눔손글씨펜
1.49 1.49 1.49 1.3|gangwoneduallbold,gangwonedualllight,gangwoneduhyeonoktmedium,gangwonedusaeeummedium,makgeolli,강원교육모두bold,강원교육모두light,강원교육새음medium,강원교육현옥샘medium,포천막걸리체
1.82|kbizgob,kbizgoh,kbizgol,kbizgom,kbizgor,kbiz한마음고딕b,kbiz한마음고딕h,kbiz한마음고딕l,kbiz한마음고딕m,kbiz한마음고딕r
1.51|d2coding,d2codingligature,imcresoojin,imcresoojinotf,pyunjir,아임크리수진,아임크리수진otf,휴먼편지체
1.69|hancomgothic,hansantteutdotum,hcrbatang,hcrdotum,한컴고딕,한컴산뜻돋움,함초롬돋움,함초롬바탕
1.73 1.3 1.73|microsoftjhenghei,microsoftjhengheilight,yugothicui,yugothicuilight,yugothicuisemibold,yugothicuisemilight,微軟正黑體,微軟正黑體light
1.44|nanumsquare,nanumsquarebold,nanumsquareextrabold,nanumsquarelight,나눔스퀘어,나눔스퀘어bold,나눔스퀘어extrabold,나눔스퀘어light
1.4 1.4 1.4 1.3|amir,hancomhoonminjeongeum_h,hancomhoonminjeongeum_v,한컴훈민정음가로쓰기,한컴훈민정음세로쓰기,휴먼아미체
1.16 1.3|cascadiacode,cascadiamono,dejavusansmono,hpsimplified,hpsimplifiedlight,trebuchetms
1.56|kbizmjob,kbizmjom,kbizmjor,kbiz한마음명조b,kbiz한마음명조m,kbiz한마음명조r
1.56 1.56 1.3|mapoagape,mapogoldenpier,mapomaponaru,mapo금빛나루,mapo마포나루,mapo애민
1.5 1.3 1.5|uddigikyokashon,uddigikyokashonk,uddigikyokashonp,udデジタル教科書体n,udデジタル教科書体nk,udデジタル教科書体np
1.66|goyang,nanumbarunpen,nanumbarunpenbold,고양체,나눔바른펜
1.38 1.38 1.38 1.3|andongkaturi,andongkaturiotf,안동엄마까투리,안동엄마까투리otf
1.13 1.3|courier,couriernew,franklingothicmedium,microsoftsansserif
1.45|expom,moeumtr,휴먼모음t,휴먼엑스포
1.68 1.68 1.68 1.3|hancommalangmalangbold,hancommalangmalangregular,한컴말랑말랑bold,한컴말랑말랑regular
1.51 1.51 1.51 1.3|hancomuljubangudaepetroglyph,kotrahope,코트라희망체,한컴울주반구대암각화체
1.65 1.3 1.65|meiryoui,microsoftjhengheiui,microsoftjhengheiuilight,microsoftyaheiui
1.49|nanumbarungothiclight,nanumbarungothicultralight,나눔바른고딕light,나눔바른고딕ultralight
1.2 1.3|bahnschrift,century,leelawadee
1.69 1.3|dubai,dubailight,dubaimedium
1.86 1.3|myanmartext,nirmalatext,nirmalatextsemilight
1.33 1.33 1.33 1.3|365break,365쉬는시간
1.58 1.3 1.58|a-otfoutaikaishostdlight,a-otf欧体楷書stdlight
1.24 1.3|bookantiqua,inkfree
1.25 1.3|bradleyhanditc,sitkatext
1.53 1.53 1.53 1.56|cafe24ssurround,카페24써라운드
1.66 1.66 1.3|ef_diary,ef_다이어리
1.36 1.3|ebrima,kristenitc
1.14 1.3|frenchscriptmt,georgia
1.34 1.34 1.34 1.3|gangwonedupower,강원교육튼튼
1.12 1.3|garamond,monotypecorsiva
1.48 1.3 1.48|hpsimplifiedhans,hpsimplifiedhanslight
1.47 1.47 1.47 1.3|hancomuljucheonjeonripetroglyph,한컴울주천전리각석체
1.36 1.36 1.36 1.3|headliner,휴먼둥근헤드라인
1.3 1.3 1.3 1.32|jalnan,여기어때잘난체
1.53|kbizmjol,kbiz한마음명조l
1.0 1.3|lucidaconsole,microsofthimalaya
1.73|malgungothic,맑은고딕
1.73 1.73 1.73 1.3|malgungothicsemilight,맑은고딕semilight
1.43 1.43 1.3|mapobackpacking,mapo배낭여행
1.7 1.7 1.3|mapodpp,mapo당인리발전소
1.62 1.62 1.3|mapodacapo,mapo다카포
1.57 1.57 1.3|mapoflowerisland,mapo꽃섬
1.64 1.64 1.3|mapohongdaefreedom,mapo홍대프리덤
1.6 1.6 1.3|mapopeacefull,mapo한아름
1.95 1.3 1.95|meiryo,メイリオ
1.31 1.3|microsoftnewtailue,pristina
1.72 1.3 1.72|microsoftyahei,微软雅黑
1.66 1.3 1.66|microsoftyaheilight,微软雅黑light
1.32|typo_babyprincessl,타이포_꼬마공주l
1.38|yetr,휴먼옛체
1.36 1.36 1.36 1.38|휴먼고딕,휴먼명조
1.41 1.3|arialblack
5.58 1.3|cambriamath
1.23 1.3|centurygothic
1.39 1.3|comicsansms
1.18 1.3|freestylescript
1.7 1.3|gabriola
1.05 1.3|haanwing2
1.07 1.3|haettenschweiler
2.27 1.3|javanesetext
1.19 1.3|juiceitc
1.38 1.3|lucidahandwriting
1.54 1.3|lucidasansunicode
1.61 1.3|mvboli
1.28 1.3|microsoftphagspa
1.27 1.3|microsofttaile
1.08 1.3|microsoftuighur
1.71 1.3 1.71|microsoftyaheiuilight
1.03 1.3|microsoftyibaiti
1.68|migu2m
1.88 1.3 1.88|notosansjp
1.88|notosanskr
1.87 1.3 1.87|notoserifjp
1.87|notoserifkr
1.35 1.3|palatinolinotype
1.57 1.3|papyrus
2.65 1.3|sansserifcollection
1.76 1.3|segoeprint
1.58 1.3|segoescript
1.32 1.3|sylfaen
1.21 1.3|tahoma
`;
const MAP = new Map();
for (const row of TABLE.trim().split('\n')) { const [k, names] = row.split('|'), [a, b = a, c = b, d = c] = k.split(' ').map(Number); for (const n of names.split(',')) MAP.set(n, [a, b, c, d]); }
const KANA = /[\u3040-\u30ff]/, HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/, WIDE = /[\u1100-\u11ff\u2e80-\ud7af\uf900-\ufaff\uff00-\uffef]/;
const key = (font) => String(font || '').replace(/\s/g, '').toLowerCase();
// 깔려 있지 않은 글꼴을 워드가 대신 그리는 글꼴: 문서의 글꼴 표에 적힌 문자 집합과 계열로 정해진다(engines/docx의 word_substitutes와 같은 규칙)
const STAND = { 0x80: ['yugothic', 'yugothic'], 0x81: ['맑은고딕', '바탕'], 0x86: ['microsoftyahei', 'simsun'], 0x88: ['microsoftjhenghei', 'pmingliu'] };
/** fontTable.xml → 모르는 글꼴의 대신 쓸 글꼴 */
export function standIns(table) {
  const out = new Map();
  for (const f of table?.kids('w:font') || []) {
    const name = key(f.a['w:name']), alt = key(f.kid('w:altName')?.a['w:val']?.split(',')[0]), cs = parseInt(f.kid('w:charset')?.a['w:val'] || '0', 16), roman = f.kid('w:family')?.a['w:val'] === 'roman';
    if (!MAP.has(name) && cs !== 2) out.set(name, MAP.has(alt) ? alt : (STAND[cs] || ['calibri', 'cambria'])[roman ? 1 : 0]);
  }
  return out;
}

/** 글꼴 하나로 쓴 줄의 높이. kind: 0 영문, 1 한글, 2 가나, 3 한자 */
export function lineHeight(font, kind = 0, stand = null) {
  const k = key(font), v = MAP.get(k) || MAP.get(stand?.get(k)) || (/[\uac00-\ud7a3]/.test(k) ? [1.3, 1.3, 1.3, 1.3] : [1.172, 1.3, 1.3, 1.3]);
  // 일본·중국 글꼴에 없는 한글은 워드가 맑은 고딕으로 그린다
  if (kind === 1 && /^(ms|yu|meiryo|hgp?|sim|ｍｓ|游|メイリオ|kozuka|ヒラギノ|宋|黑|pming|ming|microsoft(jheng|yahei))/.test(k)) return 1.73;
  return v[kind];
}
/** 글 한 토막의 높이. 여러 글자가 섞이면 큰 쪽 */
export function runHeight(char, text = '', stand = null) {
  const kinds = new Set([...text].map((c) => (KANA.test(c) ? 2 : HANGUL.test(c) ? 1 : WIDE.test(c) ? 3 : 0))); if (!kinds.size) kinds.add(0);
  return Math.max(...[...kinds].map((k) => lineHeight(k ? char.font : char.latin || char.font, k, stand)));
}

/** 빈칸 몇 개 뒤에 글자처럼 놓인 표 하나뿐인 문단에서 그 빈칸의 폭(pt). 아니면 0.
 * 한컴의 ODT 편집기는 빈칸과 표를 더한 폭이 줄보다 넓어도 표를 다음 줄로 넘기지 않는다.
 * 엔진은 넘기므로, 연 문서에서는 이만큼 오른쪽으로 줄을 넓혀 두고 ODT로 적을 때 되돌린다. */
export function spacesBeforeTable(p) {
  if (/center|right/.test(p.shape?.align || '')) return 0;
  const list = (p.runs || []).filter((r) => r.bookmark === undefined && r.text !== ''), t = list.at(-1);
  if (list.length < 2 || !t.table || t.table.float || !list.slice(0, -1).every((r) => /^ +$/.test(r.text || ''))) return 0;
  return list.slice(0, -1).reduce((w, r) => w + r.text.length * (r.char?.size || 10) / 2 * (r.char?.ratio || 100) / 100, 0);
}
