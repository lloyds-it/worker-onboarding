import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Guards stage form submission against frozen UI states after browser BFCache restore
 * or unusually slow requests, while tracking elapsed submit seconds cleanly.
 */
export const useSubmitGuard = ({ maxLockMs = 28000 } = {}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const isMountedRef = useRef(true);
  const activeRunIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    const handlePageShow = (event) => {
      if (event?.persisted && isMountedRef.current) {
        activeRunIdRef.current += 1;
        setIsSubmitting(false);
        setElapsedSeconds(0);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      isMountedRef.current = false;
      activeRunIdRef.current += 1;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  useEffect(() => {
    if (!isSubmitting) {
      setElapsedSeconds(0);
      return undefined;
    }
    const startAt = Date.now();
    const tick = setInterval(() => {
      if (isMountedRef.current) {
        setElapsedSeconds(Math.floor((Date.now() - startAt) / 1000));
      }
    }, 1000);
    const guardTimer = setTimeout(() => {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }, maxLockMs);
    return () => {
      clearInterval(tick);
      clearTimeout(guardTimer);
    };
  }, [isSubmitting, maxLockMs]);

  const startSubmit = useCallback(() => {
    activeRunIdRef.current += 1;
    setElapsedSeconds(0);
    setIsSubmitting(true);
    return activeRunIdRef.current;
  }, []);

  const finishSubmit = useCallback((runId) => {
    if (isMountedRef.current && (runId === undefined || runId === activeRunIdRef.current)) {
      setIsSubmitting(false);
    }
  }, []);

  const cancelSubmitUi = useCallback(() => {
    activeRunIdRef.current += 1;
    if (isMountedRef.current) {
      setIsSubmitting(false);
      setElapsedSeconds(0);
    }
  }, []);

  return {
    isSubmitting,
    elapsedSeconds,
    isMountedRef,
    activeRunIdRef,
    startSubmit,
    finishSubmit,
    cancelSubmitUi
  };
};
