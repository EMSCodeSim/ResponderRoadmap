export function departmentInviteText(origin: string, department: string, code: string) {
  const joinUrl = new URL("/join", origin);
  joinUrl.searchParams.set("code", code);
  return [
    `Hi, you're invited to join ${department} on Responder Roadmap.`,
    "",
    `Join here: ${joinUrl.href}`,
    `Department join code: ${code}`,
    "",
    "Sign in or create an account, then request to join. If you're using the app, open My Department, choose Join Department, and enter the code.",
    "A Training Officer will approve your request before you get department access.",
  ].join("\n");
}

export function personalInviteText(origin: string, department: string, token: string, email: string | null) {
  const link = new URL(`/invite/${encodeURIComponent(token)}`, origin);
  return [
    `Hi, you're invited to join ${department} on Responder Roadmap.`,
    "",
    `Accept your personal invitation: ${link.href}`,
    email ? `Sign in or create an account using ${email}.` : "Sign in or create an account to accept.",
    "This link is for you only. If it has expired, ask your Training Officer for a new one.",
  ].join("\n");
}
