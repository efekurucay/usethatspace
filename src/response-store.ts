import { Problem, type Grant } from './model.js';
import type { ResponseState, Settings, Vote } from './responses.js';
import { asShare } from './shares.js';

type Row = Record<string, unknown>;
const missing = () => new Problem(404, 'Share not found');
export const responseConflict = () =>
  new Problem(409, 'Responses changed or closed. Refresh before retrying.');

// Fetch the visibility setting and votes in one snapshot. A full availability
// round can exceed D1's per-row limit, so each answer remains a separate row.
export function readResponses(id: string, shareId: string, rev: number, participant?: string) {
  // An omitted participant is the owner. An empty key asks only whether a round
  // exists. Participant requests never load other ballots when totals are private.
  const fields =
    participant === '' ? 'NULL AS participant' : 'v.participant, v.version AS voteVersion, v.choices';
  const join = participant === '' ? '' : 'LEFT JOIN responses v ON v.shareId=r.shareId AND v.rev=r.rev';
  const filter = participant ? ' AND (r.showResults=1 OR v.participant=?)' : '';
  return {
    sql: `SELECT r.version, r.open, r.showResults, ${fields}
      FROM shares s LEFT JOIN response_rounds r ON r.shareId=s.id AND r.rev=?
      ${join}${filter}
      WHERE s.artifactId=? AND s.id=? AND (s.rev=? OR r.rev IS NOT NULL)`,
    params: [rev, ...(participant ? [participant] : []), id, shareId, rev],
  };
}

export function asResponseState(rows: Row[]): ResponseState {
  const first = rows[0];
  if (!first) throw missing();
  return {
    version: Number(first.version),
    open: Boolean(first.open),
    showResults: Boolean(first.showResults),
    answers:
      first.participant === null
        ? []
        : rows.map((row) => ({
            participant: String(row.participant),
            version: Number(row.voteVersion),
            choices: JSON.parse(String(row.choices)),
          })),
  };
}

export const readResponseRevisions = `
  SELECT r.rev FROM shares s LEFT JOIN response_rounds r ON r.shareId=s.id
  WHERE s.artifactId=? AND s.id=? ORDER BY r.rev DESC LIMIT 50`;

export function asResponseRevisions(rows: Row[]) {
  if (!rows.length) throw missing();
  return rows[0].rev === null ? [] : rows.map((row) => Number(row.rev));
}

// Password verification happens before entering SQL. Compare the grant again
// inside the write so that changes during verification cannot authorize a vote.
const active = "(s.expiresAt IS NULL OR julianday(s.expiresAt)>julianday('now'))";
const reviewed = `s.id=? AND s.artifactId=? AND s.rev=? AND s.passwordHash IS ? AND s.expiresAt IS ? AND ${active}`;

export function configureRound(id: string, shareId: string, rev: number, row: Row, settings: Settings) {
  if (row.rev !== rev) throw responseConflict();
  const expiresAt = row.expiresAt as string | null;
  if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now())) throw missing();
  return {
    sql: `INSERT INTO response_rounds(shareId,rev,version,open,showResults)
      SELECT s.id,s.rev,?,?,? FROM shares s
      LEFT JOIN response_rounds r ON r.shareId=s.id AND r.rev=s.rev
      WHERE ${reviewed} AND coalesce(r.version,0)=?
      ON CONFLICT(shareId,rev) DO UPDATE SET
        version=excluded.version,open=excluded.open,showResults=excluded.showResults`,
    params: [
      settings.expected + 1,
      Number(settings.open),
      Number(settings.showResults),
      shareId,
      id,
      rev,
      row.passwordHash as string | null,
      expiresAt,
      settings.expected,
    ],
  };
}

const capacity = 500;
const count = '(SELECT count(*) FROM responses WHERE shareId=s.id AND rev=s.rev)';
const ballot = `FROM shares s LEFT JOIN response_rounds r ON r.shareId=s.id AND r.rev=s.rev
  LEFT JOIN responses v ON v.shareId=s.id AND v.rev=s.rev AND v.participant=?`;

export function recordVote(grant: Grant, participant: string, vote: Vote) {
  return {
    sql: `INSERT INTO responses(shareId,rev,participant,version,choices)
      SELECT s.id,s.rev,?,?,? ${ballot}
      WHERE ${reviewed} AND r.open=1 AND coalesce(v.version,0)=?
        AND (v.version IS NOT NULL OR ${count} < ${capacity})
      ON CONFLICT(shareId,rev,participant) DO UPDATE SET version=excluded.version,choices=excluded.choices`,
    params: [
      participant,
      vote.expected + 1,
      JSON.stringify(vote.choices),
      participant,
      grant.id,
      grant.artifactId,
      grant.rev,
      grant.passwordHash,
      grant.expiresAt,
      vote.expected,
    ],
  };
}

export const voteStatus = `
  SELECT s.id, s.rev, s.passwordHash, s.expiresAt, r.open, v.version, ${count} AS total ${ballot}
  WHERE s.id=? AND s.artifactId=? AND ${active}`;

export function voteFailure(row: Row | null | undefined, grant: Grant, vote: Vote) {
  if (!row) return missing();
  if (
    asShare(row).accessTag === grant.accessTag &&
    row.open &&
    !row.version &&
    !vote.expected &&
    Number(row.total) >= capacity
  )
    return new Problem(429, 'This round has reached its participant limit.');
  return responseConflict();
}
