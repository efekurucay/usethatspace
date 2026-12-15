export const kinds = [
  'html',
  'docs',
  'slides',
  'dashboard',
  'design',
  'design-system',
  'whiteboard',
  'mindmap',
  'sheets',
  'data',
] as const;
export type Kind = (typeof kinds)[number];
export type Files = Record<string, string>;
export interface Draft {
  title: string;
  kind: Kind;
  entry: string;
  files: Files;
  space: string;
  summary: string;
  sources: string[];
}
export interface Info extends Omit<Draft, 'files'> {
  id: string;
  rev: number;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  favorite: boolean;
  author: string;
}
export interface Artifact extends Info {
  files: Files;
}
export type Patch = Partial<Omit<Draft, 'kind' | 'files'>> & {
  files?: Record<string, string | null>;
  archived?: boolean;
  favorite?: boolean;
};
export interface Revision {
  label?: string;
  rev: number;
  author: string;
  createdAt: string;
  changed: string[];
}
export interface Comment {
  id: string;
  rev: number;
  author: string;
  createdAt: string;
  text: string;
  anchor: string;
  agent: string;
  resolved: boolean;
  parentId: string | null;
}
export interface InboxItem extends Comment {
  artifactId: string;
  title: string;
}
export type Note = Pick<Comment, 'text' | 'anchor' | 'agent' | 'parentId'>;
export interface Share {
  id: string;
  rev: number;
  expiresAt: string | null;
  protected: boolean;
}
export interface Grant extends Share {
  artifactId: string;
  passwordHash: string | null;
}
export interface Publication {
  artifactId: string;
  shareId: string;
  rev: number;
  sourceRev: number;
}
export interface PublicationTarget {
  expected: number;
  expectedShareId: string;
}
export type PublicationWrite = Pick<Draft, 'title' | 'entry' | 'files' | 'kind'> & { sourceRev: number } & (
    PublicationTarget | { expected: 0; tokenHash: string }
  );
export interface Query {
  q?: string;
  space?: string;
  kind?: Kind;
  archived?: boolean;
  favorite?: boolean;
  limit?: number;
  offset?: number;
}
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export interface Library {
  close(): void;
  list(query: Query): Info[];
  create(draft: Draft, author: string): Artifact;
  head(id: string): number;
  get(id: string, rev?: number): Artifact;
  update(id: string, baseRev: number, patch: Patch, author: string): Artifact;
  history(id: string, since?: number, limit?: number, offset?: number): Revision[];
  checkpoint(id: string, rev: number, label: string, expected: string): Revision;
  restore(id: string, baseRev: number, rev: number, author: string): Artifact;
  inbox(agent: string, limit?: number, offset?: number): InboxItem[];
  comments(id: string, limit?: number, offset?: number, openOnly?: boolean): Comment[];
  comment(id: string, note: Note, author: string, rev?: number): Comment;
  resolve(id: string, commentId: string, resolved: boolean): Comment;
  publication(key: string): Publication | null;
  publish(key: string, input: PublicationWrite): Publication;
  unpublish(key: string, target: PublicationTarget): void;
  shares(id: string): Share[];
  share(
    id: string,
    rev: number,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
  ): Share;
  grant(tokenHash: string): Grant;
  repin(id: string, shareId: string, rev: number): Share;
  revoke(id: string, shareId: string): void;
}
