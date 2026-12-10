/**
 * The minmoji alphabet.
 *
 * Rules for an emoji to get in:
 *  - exactly one Unicode code point with default emoji presentation
 *    (no ZWJ sequences, no variation selectors, no skin tones, no flags),
 *    so a code splits unambiguously with Array.from() and survives copy/paste;
 *  - Unicode 12 or older, so it renders on basically every device;
 *  - one obvious name per emoji, with no near-twins (one dog, one cat, one fish...),
 *    so a code can be read aloud ("fox pizza rocket") and typed back in;
 *  - nothing that makes a random combination unpleasant (weapons, drugs, 🍆🍑).
 *
 * NEVER reorder or remove entries once links exist: codes are stored as emoji strings,
 * so the order doesn't matter for lookup, but removing one would make its codes unparseable.
 * Appending is safe.
 */
export const GROUPS: readonly { name: string; emojis: readonly string[] }[] = [
  { name: "Animals", emojis: "🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦆🦅🦉🦇🐺🐗🐴🦄🐝🐛🦋🐌🐞🐜🦂🐢🐍🦎🦖🦕🐙🦑🦐🦀🐡🐠🐬🐳🦈🐊🦓🦍🐘🦏🐪🦒🦘🐑🐐🦌🦃🦚🦜🦢🦩🦔🦦🦥🦝🦛🦙🦞" },
  { name: "Nature", emojis: "🌵🌲🌴🍀🍁🍄🌷🌹🌻🌸🌺🌾🌰🌍🌙🌞⭐🌈⚡🔥💧🌊⛄🌋🌀🪐" },
  { name: "Food", emojis: "🍎🍐🍊🍋🍌🍉🍇🍓🍒🍍🥥🥝🍅🥑🥦🥕🌽🥒🥔🧅🧄🥐🥖🥨🧀🥚🥞🥓🍗🍔🍟🍕🌭🥪🌮🌯🍿🍣🍙🍜🍩🍪🎂🧁🍫🍬🍭🍯🍦🥜🥛☕🍵🥤🧂🥟🥗🍝🥯🧇🧃" },
  { name: "Play", emojis: "⚽🏀🏈⚾🎾🏐🎱🏓🏸🥊🎯🎳🎮🎲🧩🎸🎹🎺🎻🥁🎷🎤🎧🎨🎬🎪🎭🃏🀄" },
  { name: "Stuff", emojis: "🎁🎈🎉🎀🏆🏅👑🎩👓👟👠👢🧢🧦🧤🧣👕👖👗🎒👜💍💎🔔🔑🔒🔨🔧🧲🔭🔬💡🔦🧯🧸🪁🪀🧭⌛⏰📱💻📷📺📻💾💿📚📌📎📏📦📫🧪🧬🧹🧺🧼🛁🚿🪑🚪" },
  { name: "Places", emojis: "⚓⛵🚀🚁🚂🚗🚕🚌🚑🚒🚓🚜🚲🛴🛹🚦🛸🗿🗽🗼🏰🏠⛺🎡🎢🌉⛲🗻💰🎃🎄" },
  { name: "Characters", emojis: "🤖👻👽🤡👾🎅🦷👀👂👃👍👋👏✋💪🧠🦴" },
  { name: "Faces", emojis: "😀😂😍😎🤔😴😡😱🤯🥶🥵🤠🥳😇😈🤓😭🤢🙃😉🤑🥺😬🤐🤧😷" },
  { name: "Symbols", emojis: "💯💤💥💫💬💖✨🎵🔮🧿🏁🚩🔋🧊🧱🎏🎐🏮🧧🎫🚧🛒🧳☔🔱🎴" },
].map((g) => ({ name: g.name, emojis: Array.from(g.emojis) }));

/** Every emoji, in group order. Groups are for the picker; the alphabet is what codes use. */
export const ALPHABET: readonly string[] = GROUPS.flatMap((g) => g.emojis);

const INDEX = new Map(ALPHABET.map((e, i) => [e, i]));

/**
 * Shortest *random* code we hand out: 348^3 ≈ 42M combinations before we need a 4th emoji.
 * Shorter codes are never random. 2 emojis are Rare (paid, rented yearly) and 1 emoji is
 * Legendary (reserved), so that space stays clean for vanity codes.
 */
export const MIN_LENGTH = 3;
export const MAX_LENGTH = 8;
/** Shortest code a URL may contain (vanity codes included). */
export const MIN_PARSE_LENGTH = 1;

/** Uniformly random code of `length` emojis (rejection sampling, so no modulo bias). */
export function randomCode(length: number): string {
  const n = ALPHABET.length;
  const limit = Math.floor(0x10000 / n) * n;
  const out: string[] = [];
  const buf = new Uint16Array(length * 2);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    for (const v of buf) {
      if (v < limit) out.push(ALPHABET[v % n]);
      if (out.length === length) break;
    }
  }
  return out.join("");
}

/**
 * Turn whatever arrived in a URL path into a canonical code, or null if it can't be one.
 * Tolerates percent-encoding, stray variation selectors (U+FE0F/FE0E) that some keyboards
 * and chat apps add, whitespace, and a trailing slash.
 */
export function parseCode(raw: string): string | null {
  let s = raw;
  try {
    s = decodeURIComponent(s);
  } catch {
    return null;
  }
  s = s.replace(/[︎️\s/]/g, "");
  const chars = Array.from(s);
  if (chars.length < MIN_PARSE_LENGTH || chars.length > MAX_LENGTH) return null;
  return chars.every((c) => INDEX.has(c)) ? chars.join("") : null;
}
