"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

/**
 * `router.refresh()` keeps fetching data after a server action resolves, but a
 * component's own `busy`/`isSubmitting` flag turns off at that point — which
 * is why spinners stop before the page actually finishes updating.
 *
 * Refreshing inside a transition lets callers keep their spinner running until
 * the refreshed UI has been committed:
 *
 *   const { isRefreshing, refresh } = useRefresh();
 *   const pending = busy || isRefreshing;
 */
export function useRefresh() {
  const router = useRouter();
  const [isRefreshing, startRefresh] = React.useTransition();

  const refresh = React.useCallback(() => {
    startRefresh(() => router.refresh());
  }, [router, startRefresh]);

  return { isRefreshing, refresh };
}
