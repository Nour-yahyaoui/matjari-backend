"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { authStore } from "@/lib/api";
import { Skeleton } from "@/components/ui";

/** Entry point: straight to the dashboard (which redirects to /login when signed out). */
export default function IndexPage() {
  const router = useRouter();

  useEffect(() => {
    const target = authStore.token() ? "/dashboard" : "/login";
    router.replace(target);
  }, [router]);

  return (
    <div className="container stack-lg" style={{ paddingTop: "var(--s-9)" }}>
      <Skeleton width={220} height={36} />
      <Skeleton width="100%" height={140} radius={20} />
      <Skeleton width="100%" height={240} radius={20} />
    </div>
  );
}
