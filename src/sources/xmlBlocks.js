/**
 * Read `<open>…</close>` blocks from feed text in linear time.
 *
 * A lazy `<a>([\s\S]*?)</a>` rescans the rest of the text from every opening
 * tag that has no closing tag, so a broken or hostile feed of a few megabytes
 * can hold the server's only thread for minutes. Here the first block without
 * a closing tag ends the search: no later one can have it either.
 *
 * Both patterns need the `g` flag. Neither may contain a quantifier that runs
 * past the next `<` (write `[^<>]*`, not `[^>]*`), or the search for the tag
 * itself becomes quadratic.
 *
 * @param {string} text
 * @param {RegExp} open
 * @param {RegExp} close
 * @returns {Generator<{ body: string, open: RegExpExecArray }>}
 */
export function* xmlBlocks(text, open, close) {
  // Own copies: a caller may pass shared literals and stop early.
  const start = new RegExp(open);
  const end = new RegExp(close);
  let match;
  while ((match = start.exec(text)) !== null) {
    end.lastIndex = start.lastIndex;
    const closing = end.exec(text);
    if (!closing) return;
    yield { body: text.slice(start.lastIndex, closing.index), open: match };
    start.lastIndex = end.lastIndex;
  }
}

/** The first block's body, or undefined. */
export function firstXmlBlock(text, open, close) {
  for (const { body } of xmlBlocks(text, open, close)) return body;
  return undefined;
}
