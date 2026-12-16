CREATE TABLE IF NOT EXISTS revisions (
  artifactId TEXT NOT NULL,
  rev INTEGER NOT NULL CHECK (rev > 0),
  info TEXT NOT NULL,
  changed TEXT NOT NULL,
  objectKey TEXT NOT NULL,
  PRIMARY KEY (artifactId, rev)
) STRICT;
CREATE TABLE IF NOT EXISTS bundle_chunks (
  objectKey TEXT NOT NULL,
  part INTEGER NOT NULL CHECK (part BETWEEN 0 AND 27),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 524288),
  PRIMARY KEY (objectKey, part)
) STRICT;
CREATE TABLE IF NOT EXISTS checkpoints (
  artifactId TEXT NOT NULL,
  rev INTEGER NOT NULL,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  PRIMARY KEY (artifactId, rev),
  FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev)
) STRICT;
CREATE TABLE IF NOT EXISTS artifacts (
  searchId INTEGER PRIMARY KEY,
  id TEXT UNIQUE NOT NULL,
  head INTEGER NOT NULL,
  FOREIGN KEY (id, head) REFERENCES revisions(artifactId, rev)
) STRICT;
CREATE TABLE IF NOT EXISTS app_data (
  artifactId TEXT PRIMARY KEY REFERENCES artifacts(id),
  version INTEGER NOT NULL CHECK (version > 0),
  body TEXT NOT NULL
) STRICT;
CREATE VIRTUAL TABLE IF NOT EXISTS catalog USING fts5(
  title, summary, space, kind, sources, paths, id, tokenize='unicode61 remove_diacritics 2'
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  artifactId TEXT NOT NULL,
  rev INTEGER NOT NULL,
  parentId TEXT,
  body TEXT NOT NULL,
  resolved INTEGER NOT NULL CHECK (resolved IN (0,1)),
  UNIQUE (artifactId, id),
  FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev),
  FOREIGN KEY (artifactId, parentId) REFERENCES comments(artifactId, id)
) STRICT;
CREATE INDEX IF NOT EXISTS questions_by_agent
  ON comments (lower(trim(json_extract(body, '$.agent'))))
  WHERE resolved = 0 AND parentId IS NULL;
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  artifactId TEXT NOT NULL,
  rev INTEGER NOT NULL,
  tokenHash TEXT UNIQUE NOT NULL,
  passwordHash TEXT,
  expiresAt TEXT,
  FOREIGN KEY (artifactId, rev) REFERENCES revisions(artifactId, rev)
) STRICT;
CREATE INDEX IF NOT EXISTS shares_by_artifact ON shares(artifactId);
CREATE TABLE IF NOT EXISTS link_previews (
  shareId TEXT PRIMARY KEY REFERENCES shares(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  image TEXT NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS clear_link_preview AFTER UPDATE OF rev, passwordHash ON shares
BEGIN
  DELETE FROM link_previews WHERE shareId=NEW.id AND (rev<>NEW.rev OR NEW.passwordHash IS NOT NULL);
END;
CREATE TABLE IF NOT EXISTS response_rounds (
  shareId TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  open INTEGER NOT NULL CHECK (open IN (0,1)),
  showResults INTEGER NOT NULL CHECK (showResults IN (0,1)),
  PRIMARY KEY (shareId, rev)
) STRICT;
CREATE TABLE IF NOT EXISTS responses (
  shareId TEXT NOT NULL,
  rev INTEGER NOT NULL,
  participant TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  choices TEXT NOT NULL,
  PRIMARY KEY (shareId, rev, participant),
  FOREIGN KEY (shareId, rev) REFERENCES response_rounds(shareId, rev) ON DELETE CASCADE
) STRICT;
CREATE TRIGGER IF NOT EXISTS close_response_round AFTER UPDATE OF rev ON shares
WHEN NEW.rev <> OLD.rev
BEGIN
  UPDATE response_rounds SET open=0, showResults=0, version=version+1
    WHERE shareId=OLD.id AND rev=OLD.rev;
END;
CREATE TABLE IF NOT EXISTS publications (
  key TEXT PRIMARY KEY,
  shareId TEXT UNIQUE NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  publishedRev INTEGER NOT NULL CHECK (publishedRev > 0),
  sourceRev INTEGER NOT NULL CHECK (sourceRev > 0)
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS attempts (
  key TEXT PRIMARY KEY,
  until INTEGER NOT NULL,
  total INTEGER NOT NULL
) STRICT;
