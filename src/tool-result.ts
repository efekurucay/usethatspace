import { Problem } from './model.js';
export function result(data: unknown, failed = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], isError: failed };
}
export async function respond(run: () => unknown) {
  try {
    return result(await run());
  } catch (err) {
    return result(
      err instanceof Problem ? { error: err.message, status: err.status } : { error: 'Operation failed' },
      true,
    );
  }
}
