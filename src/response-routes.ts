import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { digest, equal } from './access.js';
import { Problem, type Grant, type Service } from './model.js';
import { accessTag } from './shares.js';
import { revision } from './validate.js';
import {
  responseForm,
  settingsSchema,
  summarize,
  validateVote,
  voteSchema,
  type Report,
  type Participation,
} from './responses.js';

export const responseCommand = z.strictObject({
  rev: revision,
  expectedTag: accessTag,
  settings: settingsSchema.optional(),
});

export async function managePublicationResponses(store: Service, key: string, input: unknown) {
  const { expectedShareId, ...command } = responseCommand
    .extend({ expectedShareId: z.string().uuid() })
    .parse(input);
  const current = await store.publication(key);
  if (!current || current.shareId !== expectedShareId)
    throw new Problem(409, 'Publication changed. Check the server again.');
  return manageResponses(store, current.artifactId, current.shareId, command);
}

export async function manageResponses(
  store: Service,
  id: string,
  shareId: string,
  input: unknown,
): Promise<Report> {
  const { rev, expectedTag, settings } = responseCommand.parse(input);
  const share = (await store.shares(id)).find((link) => link.id === shareId);
  if (!share) throw new Problem(404, 'Link unavailable.');
  if (share.accessTag !== expectedTag) throw new Problem(409, 'The link changed. Reopen sharing.');
  let form = null;
  try {
    form = responseForm(await store.get(id, rev));
  } catch (error) {
    // Keep earlier rounds reachable when a new web app revision omits or invalidates its form.
    if (settings || !(error instanceof Problem) || error.status !== 400) throw error;
  }
  if (settings) await store.configureResponses(id, shareId, rev, expectedTag, settings);
  const state = await store.responseState(id, shareId, rev);
  return {
    form,
    rev,
    revisions: await store.responseRevisions(id, shareId),
    version: state.version,
    showResults: state.showResults,
    results: form ? summarize(form, state) : { total: 0, open: false, counts: [], best: [] },
  };
}

// Bind reader access to the exact grant approved by /api/view without retaining a password in the browser.
export function responseProof(owner: string, grant: Grant) {
  return createHmac('sha256', owner)
    .update('responses:' + grant.accessTag)
    .digest('hex');
}

const reader = z.strictObject({
  token: z.string().min(1).max(128),
  proof: accessTag,
  participant: z.string().regex(/^[a-f0-9]{64}$/),
});
const submit = reader.extend({ vote: voteSchema });

export async function participate(
  store: Service,
  owner: string,
  write: boolean,
  input: unknown,
  limit: (shareId: string, participant: string) => Promise<void>,
): Promise<Participation> {
  const command = write ? submit.parse(input) : reader.parse(input);
  const hash = digest(command.token);
  const grant = await store.grant(hash);
  if (!equal(responseProof(owner, grant), command.proof))
    throw new Problem(403, 'Link changed. Reload this page.');
  const { id, artifactId, rev } = grant;
  const participant = digest(id + '-' + rev + '-' + command.participant);
  if (write) await limit(id, participant);
  const form = responseForm(await store.get(artifactId, rev));
  if ('vote' in command) {
    const vote = voteSchema.parse(command.vote);
    validateVote(form, vote);
    await store.submitResponse(grant, participant, vote);
  }
  const state = await store.responseState(artifactId, id, rev, participant);
  if (!state.version || (await store.grant(hash)).accessTag !== grant.accessTag)
    throw new Problem(404, 'Responses unavailable.');
  const mine = state.answers.find((a) => a.participant === participant);
  return {
    open: state.open,
    showResults: state.showResults,
    mine: { version: mine?.version ?? 0, choices: mine?.choices ?? [] },
    ...(state.showResults ? { results: summarize(form, state) } : {}),
  };
}
