/** A longer word is no word or number of anyone's, and breaks on paper wherever a sheet makes it. */
const longestWord = 35;

/** Whether paper may hold each word of `text` in one piece (#814). */
export function wordsFit(text: string): boolean {
  return text.split(/\s+/).every((word) => word.length <= longestWord);
}
