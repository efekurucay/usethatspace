import type { ResponseState, Settings, Vote } from './responses.js';

export const kinds = [
  'html',
  'docs',
  'slides',
  'dashboard',
  'poll',
  'availability',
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
export interface LinkPreview {
  title: string;
  description: string;
  image: string;
}
export interface LinkAccess {
  accessTag: string;
  expiresAt: string | null;
  protected: boolean;
}
export interface Share extends LinkAccess {
  id: string;
  rev: number;
}
export interface Grant extends Share {
  artifactId: string;
  passwordHash: string | null;
}
export interface Publication extends LinkAccess {
  artifactId: string;
  shareId: string;
  rev: number;
  sourceRev: number;
}
export interface PublicationTarget {
  expected: number;
  expectedShareId: string;
  expectedTag: string;
}
export type PublicationWrite = Pick<Draft, 'title' | 'entry' | 'files' | 'kind'> & {
  sourceRev: number;
  preview?: LinkPreview;
} & (
    | PublicationTarget
    | { expected: 0; tokenHash: string; passwordHash: string | null; expiresAt: string | null }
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
export type Service = Awaitable<Library>;
export type Awaitable<T> = {
  [K in keyof T]: T[K] extends (...args: infer P) => infer R ? (...args: P) => R | Promise<R> : never;
};

export interface Library {
  responseState(id: string, shareId: string, rev: number, participant?: string): ResponseState;
  responseRevisions(id: string, shareId: string): number[];
  configureResponses(id: string, shareId: string, rev: number, tag: string, settings: Settings): void;
  submitResponse(grant: Grant, participant: string, vote: Vote): void;
  readData(id: string, rev: number): import('./app-data.js').AppData;
  writeData(id: string, rev: number, expected: number, value: unknown): import('./app-data.js').AppData;
  close(): void;
  list(query: Query, includeLinks?: boolean): Info[];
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
  preview(shareId: string, image: boolean): LinkPreview | null;
  share(
    id: string,
    rev: number,
    tokenHash: string,
    passwordHash: string | null,
    expiresAt: string | null,
    preview?: LinkPreview,
  ): Share;
  grant(tokenHash: string): Grant;
  protect(
    id: string,
    shareId: string,
    expectedTag: string,
    passwordHash: string | null | undefined,
    expiresAt: string | null,
  ): Share;
  repin(id: string, shareId: string, rev: number, expectedTag: string, preview?: LinkPreview): Share;
  revoke(id: string, shareId: string, expectedTag: string): void;
}
