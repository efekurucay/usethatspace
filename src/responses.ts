import { z } from 'zod';
import { Problem, type Draft } from './model.js';

const question = z.string().trim().min(1).max(240);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/);
const formSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('poll'),
    question,
    options: z.array(z.string().trim().min(1).max(120)).min(2).max(20),
    multiple: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('availability'),
    question,
    dates: z.array(z.iso.date()).min(1).max(14),
    timeZone: z.string().min(1).max(80),
    start: clock,
    end: clock,
    duration: z.number().int().min(15).max(240).multipleOf(15),
  }),
]);
export type Form = z.infer<typeof formSchema>;
export const settingsSchema = z.strictObject({
  expected: z.number().int().nonnegative(),
  open: z.boolean(),
  showResults: z.boolean(),
});
export const voteSchema = z.strictObject({
  expected: z.number().int().nonnegative(),
  choices: z.array(z.number().int().min(0).max(1329)).max(1330),
});
export type Settings = z.infer<typeof settingsSchema>;
export type Vote = z.infer<typeof voteSchema>;
export type ResponseState = Omit<Settings, 'expected'> & {
  version: number;
  answers: { participant: string; version: number; choices: number[] }[];
};
export type Results = { open: boolean; total: number; counts: number[]; best: number[] };
export type Participation = {
  open: boolean;
  showResults: boolean;
  mine: { version: number; choices: number[] };
  results?: Results;
};
export const reportSchema = z.strictObject({
  form: formSchema.nullable(),
  rev: z.number().int().positive(),
  revisions: z.array(z.number().int().positive()).max(50),
  version: z.number().int().nonnegative(),
  showResults: z.boolean(),
  results: z.strictObject({
    open: z.boolean(),
    total: z.number().int().min(0).max(500),
    counts: z.array(z.number().int().min(0).max(500)).max(1330),
    best: z.array(z.number().int().min(-1).max(500)).max(1330),
  }),
});
export type Report = z.infer<typeof reportSchema>;

const invalid = (message: string) => new Problem(400, message);
const step = 15 * 60_000;

// Resolve wall times using the organizer's zone. A repeated or missing hour
// would make a cell ambiguous, so require a window with a single UTC offset.
export function slots(form: Form): string[] {
  if (form.type === 'poll') return form.options;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: form.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    throw invalid('Choose a valid time zone.');
  }
  function local(instant: number) {
    const p = Object.fromEntries(
      formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]),
    );
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return form.dates.flatMap((date) => {
    const start = Date.parse(date + 'T' + form.start + ':00Z');
    const end = Date.parse(date + 'T' + form.end + ':00Z');
    if (end - start < form.duration * 60_000) throw invalid('The time range must fit the meeting duration.');
    const offsets = new Set([start - 86400000, end + 86400000].map((ms) => local(ms) - ms));
    function resolve(time: number) {
      const values = [...offsets].map((offset) => time - offset).filter((ms) => local(ms) === time);
      if (values.length !== 1) throw invalid('Choose hours outside a clock change.');
      return values[0];
    }
    const first = resolve(start);
    if (resolve(end) - first !== end - start) throw invalid('Choose hours outside a clock change.');
    return Array.from({ length: (end - start) / step }, (_, i) => new Date(first + i * step).toISOString());
  });
}

export function readForm(text: string, kind?: string): Form {
  if (!text || text.length > 16384) throw invalid('Use a responses.json file up to 16,384 characters.');
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw invalid('Check the JSON syntax of the response form.');
  }
  const result = formSchema.safeParse(value);
  if (!result.success)
    throw invalid(
      'Check the response form field “' + (result.error.issues[0]?.path.join('.') || 'type') + '”.',
    );
  const form = result.data;
  if (kind && form.type !== kind) throw invalid('The response form must match the artifact type.');
  if (form.type === 'poll') {
    if (new Set(form.options.map((v) => v.toLowerCase())).size !== form.options.length)
      throw invalid('Use distinct poll options.');
  } else {
    if (form.dates.some((date, i) => date < '1970-01-01' || (i > 0 && form.dates[i - 1] >= date)))
      throw invalid('Use unique dates in chronological order, starting in 1970.');
    slots(form);
  }
  return form;
}

type Bundle = Pick<Draft, 'kind' | 'entry' | 'files'>;
export function supportsResponses(a: Pick<Draft, 'kind'>) {
  return a.kind === 'html' || a.kind === 'poll' || a.kind === 'availability';
}
export function hasForm(a: Bundle) {
  return (
    a.kind === 'poll' ||
    a.kind === 'availability' ||
    (a.kind === 'html' && a.entry !== 'responses.json' && Object.hasOwn(a.files, 'responses.json'))
  );
}
export function responseForm(a: Bundle) {
  if (!hasForm(a)) throw invalid('This revision has no response form.');
  return a.kind === 'html' ? readForm(a.files['responses.json']) : readForm(a.files[a.entry], a.kind);
}

export function validateVote(form: Form, vote: Vote) {
  const length = slots(form).length;
  const { choices } = vote;
  if (form.type === 'poll' && (!choices.length || (!form.multiple && choices.length > 1)))
    throw invalid('Check the number of selected options.');
  if (choices.some((choice, i) => choice >= length || (i > 0 && choices[i - 1] >= choice)))
    throw invalid('Choose valid options once, in order.');
}

export function summarize(form: Form, state: ResponseState): Results {
  const times = slots(form);
  const counts = times.map(() => 0);
  const best: number[] = [];
  let span = 0;
  if (form.type === 'availability') {
    span = form.duration / 15;
    const perDay = times.length / form.dates.length;
    for (let i = 0; i < times.length; i++) best.push((i % perDay) + span <= perDay ? 0 : -1);
  }
  // Only a continuous run from the same answer can cover a meeting.
  for (const { choices } of state.answers) {
    let previous = -2,
      run = 0;
    for (const index of choices) {
      counts[index]++;
      run = index === previous + 1 ? run + 1 : 1;
      previous = index;
      const start = index - span + 1;
      if (span && run >= span && best[start] >= 0) best[start]++;
    }
  }
  return { open: state.open, total: state.answers.length, counts, best };
}
