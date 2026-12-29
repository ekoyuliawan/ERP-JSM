// A text area that shows one line of its text until it is typed in, and then all of it over what is
// under it: nothing else on the form moves. Its style sheet says how it looks while it is folded.

/** Goes on focus and on input. */
export function unfold(input: HTMLTextAreaElement): void {
  input.style.height = '0';
  const edges = input.offsetHeight - input.clientHeight;
  input.style.height = `${String(input.scrollHeight + edges)}px`;
}

/** Goes on blur. */
export function fold(input: HTMLTextAreaElement): void {
  input.style.height = '';
  input.scrollTop = 0;
}
