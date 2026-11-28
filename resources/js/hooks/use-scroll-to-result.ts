import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Brings a scan's result into view.
 *
 * On a phone the camera and the manual field fill the screen, so the
 * scanned parcel renders below the fold and the agent has to scroll to
 * reach its button on every parcel. Put `ref` on the result's wrapper and
 * call `reveal()` once a scan has succeeded.
 *
 * It scrolls after the next render rather than at the call, because the
 * result is not on the page yet when the scan answers. Each call scrolls
 * again, so a second scan lands on its parcel too.
 */
export function useScrollToResult<T extends HTMLElement = HTMLDivElement>() {
    const ref = useRef<T>(null);
    const [scans, setScans] = useState(0);

    useEffect(() => {
        if (scans === 0) {
            return;
        }

        const reduceMotion = window.matchMedia(
            '(prefers-reduced-motion: reduce)',
        ).matches;

        ref.current?.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'start',
        });
    }, [scans]);

    const reveal = useCallback(() => setScans((count) => count + 1), []);

    return { ref, reveal };
}
