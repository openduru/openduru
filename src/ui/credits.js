// 정보 창과 설정 맨 아래, 홈페이지가 한 벌로 쓰는 글(openduru-site의 .fine과 맞춘다). 모두 적은 고지는 licenses.txt.
import { APP_NAME } from '../app-name.js';

export const CREDITS = () => '문서는 rhwp(MIT)와 이음오피스의 고침(Apache-2.0), rdocx(MIT, Apache-2.0), BetterOffice(Apache-2.0), rxls(MIT), pdf.js(Apache-2.0), pdf-lib(MIT)로, 영상과 소리는 mpv·FFmpeg(LGPL)와 Symphonia(MPL-2.0)로, 글자 읽기는 PaddleOCR(Apache-2.0)와 ONNX Runtime(MIT)으로 만들었습니다. 이음오피스는 영감을 준 프로젝트이며, 함께 만들거나 보증하는 관계는 아닙니다.';
// 한글과컴퓨터의 문장은 공개 문서를 쓰는 조건이라 빼거나 줄이지 않는다
export const LEGAL = () => `본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다. ‘한글’, ‘한컴’, ‘HWP’는 한글과컴퓨터의 상표이고 Microsoft, Windows, Word, Excel, PowerPoint는 Microsoft의, Android는 Google의 상표입니다. ${APP_NAME}는 이 회사들과 관계없는 독립 프로젝트입니다.`;
