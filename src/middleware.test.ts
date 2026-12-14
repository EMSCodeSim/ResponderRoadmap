import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { middleware } from "./middleware";

vi.mock("@/server/session", () => ({ verifySessionToken: vi.fn() }));

const origin = "https://responderroadmap.com";

describe("anonymous career landing pages", () => {
  it.each([
    "/firefighter-career-record-app",
    "/ems-career-log-app",
    "/ems-career-log-app?source=emscode-jobs-index",
  ])("continues to the page at %s without a redirect", async (path) => {
    const response = await middleware(new NextRequest(origin + path));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it.each([
    "/dashboard",
    "/firefighter-career-record-app/private",
    "/ems-career-log-app/private",
  ])("keeps %s behind sign-in", async (path) => {
    const response = await middleware(new NextRequest(origin + path));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe(path);
  });
});
