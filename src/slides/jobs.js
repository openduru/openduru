// 일꾼과 시험이 함께 쓰는 엔진 부르기. 엔진의 오류({ code, message } 글)를 그대로 던진다.
export function serve(Deck) {
  let deck = null;
  const jobs = {
    open({ bytes }) { deck?.free(); deck = null; deck = new Deck(bytes); return { fonts: deck.fonts(), deck: deck.call('snapshot', '{}') }; },
    fonts({ list }) { for (const [family, bold, italic, bytes, last] of list) deck.addFont(family, bold, italic, bytes, !!last); return true; },
    draw({ at }) { return deck.draw(at); },
    media({ path }) { return deck.media(path); },
    save() { return deck.save(); },
    call({ name, args }) { return deck.call(name, JSON.stringify(args || {})); },
  };
  return (op, args = {}) => { try { return jobs[op](args); } catch (e) { if (typeof e === 'string') { let r; try { r = JSON.parse(e); } catch { r = { code: 'refused', message: e }; } throw r; } throw e; } };
}
