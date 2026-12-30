import { beforeEach, describe, expect, it, vi } from "vitest";

const 包里 = vi.hoisted(() => ({ 凭据: vi.fn(async () => ({ appId: "a", appSecret: "b" })), 邀请: vi.fn(async () => ({ ok: true as const, message: "话" })) }));
vi.mock("@/packs/feishu/lib/feishu-login", async (原) => ({ ...(await 原<object>()), 飞书登录凭据: 包里.凭据 }));
vi.mock("@/packs/channels/ui/ai", () => ({ draftInvite: 包里.邀请 }));
import { 服务端零散口of } from "@/packs/misc-server-steps";
import { 零散口of } from "@/packs/misc-steps";

describe("零散口（T-1706）", () => {
  beforeEach(() => vi.clearAllMocks());
  it("装着：原样转调", async () => {
    expect(await 服务端零散口of(() => true).飞书登录凭据()).toEqual({ appId: "a", appSecret: "b" });
    expect(await 零散口of(() => true).起草邀请({ customerId: "c" })).toEqual({ ok: true, message: "话" });
    expect(包里.邀请).toHaveBeenCalledWith({ customerId: "c" });
  });
  it("没装：飞书当没接、邀请回一句，包里一次不调", async () => {
    expect(await 服务端零散口of(() => false).飞书登录凭据()).toBeNull();
    expect(await 零散口of(() => false).起草邀请({ customerId: "c" })).toEqual({ ok: false, error: "这家没装渠道，不能起草邀请" });
    expect(包里.凭据).not.toHaveBeenCalled();
    expect(包里.邀请).not.toHaveBeenCalled();
  });
});
