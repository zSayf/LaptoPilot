/** Remove only known empty opening phrases from old assistant replies.
 * User messages and substantive sentences are left intact.
 */
export function cleanAssistantOpening(text: string): string {
  const cleaned = text.replace(/^(?:تمام، ممتاز جد[ًاً]*[.!،]?|تمام جد[ًاً]*[.!،]?|تمام، فهمت عليك[.!،]?|حلو قوي[.!،]?|ممتاز جد[ًاً]*[.!،]?|تمام[،!])\s*/u, '')
    .replace(/^دلوقتي، خليني أجمعلك[^\n]*:\s*\n+/u, '').trimStart();
  return cleaned.trim() ? cleaned : text;
}
