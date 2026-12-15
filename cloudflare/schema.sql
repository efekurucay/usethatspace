CREATE TABLE IF NOT EXISTS revisions (
  artifactId TEXT NOT NULL,
  rev INTEGER NOT NULL CHECK (rev > 0),
  info TEXT NOT NULL,
  changed TEXT NOT NULL,
  objectKey TEXT NOT NULL,
  PRIMARY KEY (artifactId, rev)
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
