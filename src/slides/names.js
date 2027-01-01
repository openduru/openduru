/** 파워포인트로 여는 파일. 옛 PPT는 왜 못 여는지 알려 주려고 함께 받는다 */
export const isSlides = (name) => /\.(pptx|pptm|ppsx|ppsm|potx|ppt|pps)$/i.test(name);
