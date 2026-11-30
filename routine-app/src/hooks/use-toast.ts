import { useCallback, useRef, useState } from 'react';

import type { ToastKind } from '@/components/toast';

export function useToast(durationMs = 1600) {
  const [toast, setToast] = useState<{ message: string; kind: ToastKind } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    /** `holdMs` overrides how long this one stays, e.g. a two-line message (user, 2026-12-01). */
    (text: string, kind: ToastKind = 'success', holdMs?: number) => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ message: text, kind });
      timer.current = setTimeout(() => setToast(null), holdMs ?? durationMs);
    },
    [durationMs]
  );

  return { toastMessage: toast?.message ?? null, toastKind: toast?.kind ?? 'success', showToast };
}
