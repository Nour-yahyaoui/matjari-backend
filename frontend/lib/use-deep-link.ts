"use client";

import { useEffect, useState } from "react";

/**
 * Reads the URL query string on the client.
 *
 * We deliberately avoid `useSearchParams()` from next/navigation: it forces every
 * consuming page out of static prerendering and requires a <Suspense> boundary,
 * which broke `next build` (missing-suspense-with-csr-bailout). This hook returns
 * an empty URLSearchParams during prerender and fills it in right after mount, so
 * pages stay fully static and deep links still work.
 *
 * The returned object only changes identity once (empty → real), which is exactly
 * what the `useEffect(..., [params])` deep-link effects expect.
 */
export function useDeepLinkParams(): URLSearchParams {
  const [params, setParams] = useState<URLSearchParams>(() => new URLSearchParams());

  useEffect(() => {
    if (typeof window === "undefined") return;
    const search = window.location.search.replace(/^\?/, "");
    if (search) setParams(new URLSearchParams(search));
  }, []);

  return params;
}

export default useDeepLinkParams;
