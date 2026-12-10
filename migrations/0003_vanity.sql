-- Vanity codes: "rigged" (pick your own 3 emojis, paid once) and "rare" (2 emojis, rented
-- yearly through a Stripe subscription).
--
-- links.url was UNIQUE so the same URL always got the same random code. A paid code may point
-- at a URL that already has a random one, so uniqueness now applies to random codes only.
-- SQLite can't drop a column constraint in place, so the table is rebuilt.
--
-- reports.code references links(code), and D1 enforces foreign keys. The usual
-- `PRAGMA defer_foreign_keys` + drop + rename does NOT work here: dropping links counts every
-- report row as a violation, and renaming the new table into place doesn't uncount them, so the
-- commit fails (rehearsed: it does). Instead, park the reports in a constraint-free table, rebuild
-- links with no children pointing at it, then put the reports back, each checked as it goes in.

CREATE TABLE reports_parked AS SELECT id, code, reason, details, created_at FROM reports;
DROP TABLE reports;

CREATE TABLE links_new (
  code                   TEXT    PRIMARY KEY,
  url                    TEXT    NOT NULL,
  created_at             INTEGER NOT NULL DEFAULT (unixepoch()),
  blocked_at             INTEGER,
  blocked_reason         TEXT,
  kind                   TEXT    NOT NULL DEFAULT 'random' CHECK (kind IN ('random', 'rigged', 'rare')),
  stripe_session_id      TEXT    UNIQUE,  -- the Checkout Session that paid for it
  stripe_subscription_id TEXT,            -- rare codes only
  expired_at             INTEGER          -- rare codes whose subscription ended
);
INSERT INTO links_new (code, url, created_at, blocked_at, blocked_reason)
  SELECT code, url, created_at, blocked_at, blocked_reason FROM links;
DROP TABLE links;
ALTER TABLE links_new RENAME TO links;

CREATE UNIQUE INDEX links_random_url ON links(url) WHERE kind = 'random';
CREATE INDEX links_by_url ON links(url);
CREATE INDEX links_by_subscription ON links(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

-- Same definition as 0002.
CREATE TABLE reports (
  id         INTEGER PRIMARY KEY,
  code       TEXT    NOT NULL REFERENCES links(code),
  reason     TEXT    NOT NULL,
  details    TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO reports (id, code, reason, details, created_at)
  SELECT id, code, reason, details, created_at FROM reports_parked;
DROP TABLE reports_parked;
CREATE INDEX reports_by_code ON reports(code);

-- A code held while someone is in Stripe Checkout for it, so nobody else can buy it meanwhile.
CREATE TABLE reservations (
  code              TEXT    PRIMARY KEY,
  url               TEXT    NOT NULL,
  kind              TEXT    NOT NULL CHECK (kind IN ('rigged', 'rare')),
  stripe_session_id TEXT    UNIQUE,
  release_token     TEXT    NOT NULL,  -- lets the buyer's own browser let go of it on cancel
  expires_at        INTEGER NOT NULL,
  created_at        INTEGER NOT NULL DEFAULT (unixepoch())
);
