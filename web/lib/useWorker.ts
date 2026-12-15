'use client';
import { useEffect, useRef } from 'react';
import { WotsWorker } from './signer';

/** One worker per page; secrets are wiped (worker terminated) when the page unmounts. */
export function useWotsWorker() {
  const ref = useRef<WotsWorker | null>(null);
  useEffect(() => {
    return () => {
      ref.current?.terminate();
      ref.current = null;
    };
  }, []);
  return () => (ref.current ??= new WotsWorker());
}
