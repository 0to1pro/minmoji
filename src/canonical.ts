/**
 * Where to permanently redirect `url`, or null if it's already canonical.
 * Only the canonical host's own aliases are touched (www., and http:// on the bare host),
 * so localhost, previews and anything else pass through untouched.
 */
export function canonicalRedirect(url: URL, canonical: URL): string | null {
  const isAlias =
    url.hostname === `www.${canonical.hostname}` ||
    (url.hostname === canonical.hostname && url.protocol !== canonical.protocol);
  return isAlias ? `${canonical.origin}${url.pathname}${url.search}` : null;
}
