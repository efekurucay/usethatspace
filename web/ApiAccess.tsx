import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe } from 'lucide-react';
import { Modal } from './ui.js';
import { readJSON, requestURL } from './api-access.js';
import './api-access.css';

type Review = { target: URL; decide: (allow: boolean) => void };

export function useApiAccess() {
  const [review, setReview] = useState<Review>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const request = useCallback(async (input: unknown, checkRevision: () => Promise<void>) => {
    const target = requestURL(input, location.origin);
    if (active.current) throw Error('An API request is already pending.');
    const controller = new AbortController();
    active.current = controller;
    let timeout: number | undefined;
    try {
      // A cross-process frame can post its click message ahead of the browser's focus update.
      if (!(document.activeElement instanceof HTMLIFrameElement)) await new Promise(requestAnimationFrame);
      controller.signal.throwIfAborted();
      if (!navigator.userActivation?.isActive || !(document.activeElement instanceof HTMLIFrameElement))
        throw Error('Start the request from a user action in the preview.');
      const approved = await new Promise<boolean>((decide) => {
        controller.signal.addEventListener('abort', () => decide(false), { once: true });
        setReview({ target, decide });
      });
      if (!approved || controller.signal.aborted) throw Error('API request denied.');
      await checkRevision();
      controller.signal.throwIfAborted();
      timeout = window.setTimeout(() => controller.abort(), 10000);
      return await readJSON(target, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) throw Error('API request expired or cancelled.');
      throw error;
    } finally {
      clearTimeout(timeout);
      controller.abort();
      active.current = null;
    }
  }, []);

  function decide(allow: boolean) {
    review?.decide(allow);
    setReview(undefined);
  }

  const dialog = review && (
    <Modal title="Allow an external request?" onClose={() => decide(false)}>
      <div className="api-review">
        <div className="api-host">
          <Globe size={17} />
          <strong>{review.target.hostname}</strong>
        </div>
        <p>
          The preview wants to read JSON from this address. Check the full URL for private data before sending
          it.
        </p>
        <code dir="ltr">GET {review.target.href}</code>
        <p className="quiet">
          The site can see your IP address and workspace origin. Space sends no cookies or sign-in keys. The
          preview can read the response.
        </p>
        <div className="row">
          <button className="btn" data-focus onClick={() => decide(false)}>
            Deny
          </button>
          <button className="btn primary" onClick={() => decide(true)}>
            Allow once
          </button>
        </div>
      </div>
    </Modal>
  );
  return { request, dialog };
}
