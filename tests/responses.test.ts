import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readForm,
  responseForm,
  slots,
  summarize,
  validateVote,
  voteSchema,
  type Form,
} from '../src/responses.js';

const meeting = {
  type: 'availability',
  question: 'When?',
  dates: ['2027-03-01', '2027-03-02'],
  timeZone: 'Europe/Istanbul',
  start: '09:00',
  end: '10:00',
  duration: 45,
} satisfies Form;
const poll = { type: 'poll', question: 'What?', options: ['A', 'B'], multiple: false } satisfies Form;

test('forms constrain author data, option indices and embedded web app forms', () => {
  const read = (form: unknown) => readForm(JSON.stringify(form));
  assert.deepEqual(read(poll), poll);
  assert.deepEqual(
    responseForm({ kind: 'html', entry: 'index.html', files: { 'responses.json': JSON.stringify(poll) } }),
    poll,
  );
  assert.throws(() => readForm(JSON.stringify(poll), 'availability'));
  for (const patch of [
    { question: ' ' },
    { options: ['A', ' a '] },
    { options: ['One'] },
    { multiple: 'yes' },
    { script: 'unexpected' },
  ])
    assert.throws(() => read({ ...poll, ...patch }));
  for (const choices of [[], [1, 0], [0, 1], [0, 0], [2]])
    assert.throws(() => validateVote(poll, { choices, expected: 0 }));
  assert.throws(() => voteSchema.parse({ expected: 0, choices: [-1] }));
  assert.throws(() => voteSchema.parse({ expected: 0, choices: [1.1] }));
  validateVote({ ...poll, multiple: true }, { expected: 0, choices: [0, 1] });
  validateVote(meeting, { expected: 0, choices: [] });
});

test('meeting totals require contiguous blocks from each person within one day', () => {
  assert.equal(slots(meeting)[0], '2027-03-01T06:00:00.000Z');
  const answers = [[0, 1], [1, 2, 3, 4], [0, 1, 2, 4, 5, 6], []].map((choices, i) => ({
    choices,
    participant: String(i),
    version: 1,
  }));
  const result = summarize(meeting, { answers, open: true, version: 1, showResults: true });
  assert.deepEqual(result.counts, [2, 3, 2, 1, 2, 1, 1, 0]);
  assert.deepEqual(result.best, [1, 1, -1, -1, 1, 0, -1, -1]);
  assert.equal(result.total, 4);
});

test('timezone boundaries and invalid grid definitions are rejected', () => {
  const read = (patch: object) => readForm(JSON.stringify({ ...meeting, ...patch }));
  for (const patch of [
    { start: '08:37' },
    { duration: 20 },
    { duration: 90 },
    { end: '08:00' },
    { dates: ['2027-02-29'] },
    { dates: ['2027-02-01', '2027-02-01'] },
    { timeZone: 'wrong' },
  ])
    assert.throws(() => read(patch));
  for (const date of ['2027-03-14', '2027-11-07']) {
    assert.throws(
      () => read({ timeZone: 'America/New_York', dates: [date], start: '01:15', end: '03:15' }),
      /clock change/,
    );
    assert.equal(slots(read({ timeZone: 'America/New_York', dates: [date] })).length, 4);
  }
  assert.equal(slots(read({ timeZone: 'Asia/Kathmandu' }))[0], '2027-03-01T03:15:00.000Z');
});
