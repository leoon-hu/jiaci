"use client";
import { useSearchParams } from "next/navigation";
import EmailLogin from "@/components/EmailLogin";

/** next 只接受站内绝对路径：//evil.com、https://evil 这类值会被 router.replace 直接带出站（审计 F004） */
function safeNext(n: string | null): string {
  return n && /^\/(?![/\\])/.test(n) ? n : "/home";
}

export default function LoginPage() {
  const params = useSearchParams();
  return <EmailLogin destination={safeNext(params.get("next"))} />;
}
