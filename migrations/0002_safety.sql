-- Links we've switched off (flagged by the reputation check, or by hand).
ALTER TABLE links ADD COLUMN blocked_at INTEGER;
ALTER TABLE links ADD COLUMN blocked_reason TEXT;

-- "This minmoji is sketchy" reports from the peek page.
CREATE TABLE reports (
  id         INTEGER PRIMARY KEY,
  code       TEXT    NOT NULL REFERENCES links(code),
  reason     TEXT    NOT NULL,
  details    TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX reports_by_code ON reports(code);
