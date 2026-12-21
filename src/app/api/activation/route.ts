import { NextRequest, NextResponse } from "next/server";
import { activationConfig, consentCookie, consentRequest, setConsent, ttl } from "@/lib/activation";
import { allow } from "@/lib/rate-limit";

const reply = (status: number) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  try {
    const cfg = activationConfig();
    if (!cfg) return reply(404);
    if (req.headers.get("origin") !== cfg.url || req.headers.get("sec-fetch-site") !== "same-origin") return reply(403);
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return reply(415);
    const length = Number(req.headers.get("content-length"));
    if (!(length > 0 && length <= 1200)) return reply(413);
    if (!allow("activation:consent", 600, 60_000)) return reply(429);
    const body = consentRequest.safeParse(await req.json().catch(() => null));
    if (!body.success || (body.data.consent && !cfg.plan.landingUrls.includes(body.data.path))) return reply(400);
    const previous = req.cookies.get(consentCookie)?.value;
    const value = await setConsent(cfg, body.data, previous);
    const res = reply(204);
    if (!value || value !== previous)
      res.cookies.set(consentCookie, value, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: value ? ttl : 0 });
    return res;
  } catch { return reply(503); }
}
