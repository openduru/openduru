// 일꾼과 시험이 함께 쓰는 엑셀 고치기 엔진 부르기. 엔진의 오류({ code, message } 글)를 풀어 던진다.
export function serve(EditBook) {
  let book = null;
  const jobs = {
    open({ bytes }) { book?.free(); book = null; book = new EditBook(bytes); return JSON.parse(book.call('state', '{}')); },
    save() { return book.save(); },
    call({ name, args }) { return JSON.parse(book.call(name, JSON.stringify(args || {}))); },
  };
  return (op, args = {}) => { try { return jobs[op](args); } catch (e) { if (typeof e === 'string') { let r; try { r = JSON.parse(e); } catch { r = { code: 'refused', message: e }; } throw r; } throw e; } };
}
