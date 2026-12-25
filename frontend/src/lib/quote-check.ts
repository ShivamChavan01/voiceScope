// Browser port of normalize_text and phrase_in in core/template_rules.py, used by
// the landing page. Keep the two in step: tests/quote-check.test.mjs covers both.
export type QuoteResult = 'confirmed' | 'caller_only' | 'not_found' | 'too_short';

export const straightenQuotes = (text: string) => text.replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"');

export function normalizeText(text: string): string {
  return straightenQuotes(text.normalize('NFKC'))
    .replace(/[\u2010-\u2015\u2212]+/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s']/gu, ' ')
    .split(/\s+/).filter(Boolean).join(' ');
}

export function phraseIn(text: string, phrase: string): boolean {
  const wanted = normalizeText(phrase);
  if (!wanted) return false;
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'u').test(normalizeText(text));
}

/** What happens to an AI judge's quote: it only counts if the agent said it in the turn the judge cited. */
export function checkQuote(turn: { speaker: 'agent' | 'caller'; text: string }, quote: string): QuoteResult {
  if (normalizeText(quote).length < 2) return 'too_short';
  if (!phraseIn(turn.text, quote)) return 'not_found';
  return turn.speaker === 'agent' ? 'confirmed' : 'caller_only';
}

/** The original words that matched, as [start, end), so the page can highlight them. */
export function matchedRange(text: string, quote: string): [number, number] | null {
  const wanted = normalizeText(quote);
  if (!wanted || !phraseIn(text, quote)) return null;
  const words = [...text.matchAll(/\S+/g)].map(word => [word.index, word.index + word[0].length] as const);
  for (let from = 0; from < words.length; from++) {
    for (let to = from; to < words.length; to++) {
      if (normalizeText(text.slice(words[from][0], words[to][1])) === wanted) return [words[from][0], words[to][1]];
    }
  }
  return [0, text.length];
}
