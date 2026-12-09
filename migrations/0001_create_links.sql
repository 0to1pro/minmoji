CREATE TABLE links (
  code       TEXT    PRIMARY KEY,           -- the emoji sequence, e.g. '🦊🍕🚀'
  url        TEXT    NOT NULL UNIQUE,       -- one code per destination
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
