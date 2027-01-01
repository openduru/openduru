// 웹에서 파일을 열고 저장하는 다리. 크롬·엣지(컴퓨터)는 고른 파일에 바로 저장하고, 나머지 브라우저는 내려받는다.
// 파일의 자리는 브라우저가 알려 주지 않으므로 경로 대신 손잡이(FileSystemFileHandle)를 탭에 적어 둔다.
const can = (name) => typeof window !== 'undefined' && window.isSecureContext && typeof window[name] === 'function';
/** 고른 파일에 바로 저장할 수 있는 브라우저인가 */
export const canSaveInPlace = () => can('showOpenFilePicker') && can('showSaveFilePicker');
const stopped = (e) => e?.name === 'AbortError';

/** 파일 고르기 → [{ file, handle }]. 그만두면 [], 이 브라우저에 없는 기능이면 null */
export async function pickFiles() {
  if (!canSaveInPlace()) return null;
  try {
    const list = await window.showOpenFilePicker({ multiple: true });
    return await Promise.all(list.map(async (handle) => ({ file: await handle.getFile(), handle })));
  } catch (e) { if (stopped(e)) return []; throw e; }
}

/** 끌어다 놓은 것들의 손잡이. 놓은 바로 그 순간에 불러야 한다 → Promise<(손잡이 | null)[]> (files와 같은 차례) */
export function dropHandles(items) {
  if (!canSaveInPlace()) return Promise.resolve([]);
  return Promise.all([...items].filter((i) => i.kind === 'file').map((i) => i.getAsFileSystemHandle?.().then((h) => (h?.kind === 'file' ? h : null), () => null) ?? null));
}

/** 새로 저장할 자리를 고른다 → 손잡이 | null(그만둠). 단추를 누른 바로 뒤에 불러야 창이 뜬다 */
export async function pickSave(name) {
  try { return await window.showSaveFilePicker({ suggestedName: name }); } catch (e) { if (stopped(e)) return null; throw e; }
}
/** 이 파일에 써도 되는지 브라우저가 사용자에게 묻는다 → 허락했는가 */
export async function mayWrite(handle) {
  const mode = { mode: 'readwrite' };
  if (!handle.queryPermission || (await handle.queryPermission(mode)) === 'granted') return true;
  return (await handle.requestPermission(mode)) === 'granted';
}
/** 지금 파일에 든 내용. 옮겼거나 지웠으면 null */
export async function readNow(handle) { try { return new Uint8Array(await (await handle.getFile()).arrayBuffer()); } catch { return null; } }
/** 파일에 쓴다. 브라우저가 임시 파일에 다 쓴 뒤 바꿔 끼우므로, 쓰다 멈추면 있던 파일이 그대로 남는다 */
export async function writeTo(handle, bytes) {
  const w = await handle.createWritable();
  try { await w.write(bytes); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
}
