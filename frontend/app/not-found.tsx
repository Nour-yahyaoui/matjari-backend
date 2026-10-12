"use client";

import Link from "next/link";
import { Button } from "@/components/ui";
import { Icon } from "@/components/icons";

export default function NotFound() {
  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="auth-card stack enter" style={{ alignItems: "center", textAlign: "center" }}>
          <span className="empty-ico" style={{ width: 88, height: 88 }}>
            <Icon name="search" size={38} />
          </span>
          <h1 className="display">404</h1>
          <p className="lead">الصفحة التي تبحث عنها غير موجودة.</p>
          <div className="row-wrap center gap-3 mt-3">
            <Link href="/dashboard">
              <Button variant="primary" size="lg" icon="gauge">
                لوحة القيادة
              </Button>
            </Link>
            <Link href="/api-console">
              <Button size="lg" icon="terminal">
                مستكشف الـ API
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
