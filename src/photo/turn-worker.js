// 사진 돌리기를 화면이 멈추지 않게 뒤에서 한다.
import { turned } from './turn.js';
self.onmessage = async ({ data: { name, bytes, deg } }) => { let out = null; try { out = await turned(name, bytes, deg); } catch { /* 깨진 사진 */ } self.postMessage(out, out ? [out.buffer] : []); };
