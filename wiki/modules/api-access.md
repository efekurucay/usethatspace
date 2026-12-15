# External API requests

## Contract

A saved HTML or React app can request one public JSON response from an owner preview. Attach the call to a user action. Replace the example address with a trusted HTTPS API that allows cross-origin browser reads.

```js
document.querySelector('button').onclick = async () => {
  const output = document.querySelector('output');
  if (!window.space?.canUseServices) {
    output.textContent = 'Open the saved app in your workspace.';
    return;
  }
  try {
    const forecast = await window.space.request({ url: 'https://api.example.org/forecast?city=Izmir' });
    output.textContent = String(forecast.temperature);
  } catch (error) {
    output.textContent = error.message;
  }
};
```

The [frame](../../src/frame.ts) sends the request through a private message channel. The [trusted preview](../../web/Preview.tsx) checks eligibility. The [permission dialog](../../web/ApiAccess.tsx) shows the destination host and complete normalized URL, with **Deny** initially focused. Only **Allow once** authorizes a single GET to that exact address. Space checks the owner session and saved revision again before sending. Leaving the preview cancels pending consent and aborts active requests. Every additional call needs a fresh review.

## Invariants and failures

- Requests require interaction in the preview. Readers, history views, unsaved edits and conflicted drafts have no API access. Agents cannot approve prompts. No permission is saved or included in a share or ZIP.
- [Address checks](../../src/api-request.ts) require HTTPS on the default port with a qualified DNS name. The URL can contain up to 2,048 characters. Direct IP addresses, the workspace hostname, local suffixes, embedded credentials, fragments and custom ports are refused. DNS can resolve a hostname to a private network. Approve only destinations you trust.
- The [browser request](../../web/api-access.ts) sends no cookies, authorization, referrer, custom headers or body. The destination can see the IP address, browser metadata, workspace origin and full URL, including parameters. Sensitive content can be encoded in the path or query. Never approve an address containing secrets. A GET may still trigger effects on a remote service.
- Redirects are refused. The remote site must allow the workspace origin using [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS). No server forwards calls or uses private credentials on behalf of an artifact. The [desktop shell](../../desktop/main.ts) checks top-level workspace origin, request type, method, frame route and target before allowing network access.
- One request can be pending per preview. The network timeout is ten seconds. Only successful JSON responses up to 256 KiB after decompression are accepted. The result is data available to the running preview. Avoid treating it as trusted HTML, executable code or authorization. A timeout, denial, stale revision, invalid result or network error rejects the promise. Do not automatically retry.
- The sandbox still resolves ordinary `fetch` calls against bundled files only. No external scripts, API keys or proxy endpoints are needed.

## Verification

Run `node --import tsx --test tests/api-access.test.ts` for [validation, limits and request options](../../tests/api-access.test.ts). Run `npm run build` and `npx playwright test e2e/api-access.spec.ts` for [owner review, refusal, stale versions and reader isolation](../../e2e/api-access.spec.ts). The [packaged desktop check](../../desktop/smoke.mjs) intercepts HTTPS inside the local window session and checks for credential leakage. All tests use synthetic data.
