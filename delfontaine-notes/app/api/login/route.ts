import { AUTH_COOKIE, passcodeToken } from "@/lib/auth";

export async function POST(req: Request) {
  const expected = process.env.APP_PASSCODE;
  if (!expected) return Response.json({ ok: true });

  const { passcode } = (await req.json().catch(() => ({}))) as { passcode?: string };
  if (typeof passcode !== "string" || passcode !== expected) {
    return Response.json({ error: "That passcode isn't right." }, { status: 401 });
  }
  const token = await passcodeToken(expected);
  const res = Response.json({ ok: true });
  res.headers.append(
    "Set-Cookie",
    `${AUTH_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${60 * 60 * 24 * 365}`
  );
  return res;
}
