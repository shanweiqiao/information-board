/**
 * @param {{ choreographer?: string, song?: { title?: string } }} credit
 * @param {boolean} english
 */
export function videoCreditTitle(credit, english) {
  const choreographer = credit.choreographer?.trim();
  const song = credit.song?.title?.trim();
  return [
    choreographer && (english ? `Choreography by ${choreographer}` : `${choreographer} 编舞`),
    song && (english ? song : `《${song}》`),
  ].filter(Boolean).join(' · ');
}
