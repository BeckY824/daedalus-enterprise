/**
 * 第三轮对抗复查 · AI 快速重发（b005246、a869c53、259f7b9、c680bf4）
 *
 * 只钉「修法本身」引出来的问题。红的保持红，等修。
 *   一、客户端：同一问题的请求总数封顶 2 次——超时重发和 5xx 重发叠起来、chatMessagesJSON 的降级叠起来
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeTestDatabases } from "./close-databases";
import { resetDb } from "./reset";
import {
  建控制库, 装桌面端, 拆桌面端, 标准凭据, 接线,
  回文本, 回JSON, 问AI, 种类, 
} from "./r2-ai-harness";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "tester-id", name: "测试员", email: "t", role: "ADMIN", title: "" }),
}));

const 根 = path.join(os.tmpdir(), `r3-review-ai-${process.pid}`);
let 目录 = "";
let 客户 = "";

beforeAll(() => 建控制库(根));
afterAll(async () => {
  await closeTestDatabases(根);
  fs.rmSync(根, { recursive: true, force: true });
});

beforeEach(async () => {
  (await import("@/lib/ai-quota")).resetAiQuota();
  (await import("@/lib/rate-limit")).重置限流();
  (await import("@/lib/llm")).重置模型探测();
  await resetDb();
  const { prisma } = await import("@/lib/prisma");
  await prisma.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "ADMIN", password: "x" } });
  客户 = (await prisma.customer.create({ data: { name: "王同学", phone: "13800000001", salesOwnerId: "tester-id" } })).id;
  目录 = 装桌面端(标准凭据("dk_test"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  拆桌面端(目录);
});

const 超时 = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");

/* ---------------- 一、客户端封顶 2 次 ---------------- */

describe("客户端：上游持续出错时，同一个问题的请求总数封顶 2 次", () => {
  it("chatJSON（起草话术）：首轮超时重发 → 重发那次 502 → 又按 5xx 再重发一次，一共 3 次", async () => {
    let 云端请求 = 0;
    const 线 = 接线({
      上游: () => new Response("bad gateway", { status: 502 }),
      云端回: (url) => {
        if (!url.includes("/chat/completions")) return null;
        云端请求++;
        // 第一次：桌面端这边首轮等待到点（代替真等 45 秒）；之后照常打到网关，上游一直 502
        if (云端请求 === 1) throw 超时();
        return null;
      },
    });
    const r = await (await import("@/app/(app)/dashboard/ai")).draftWakeup({ customerId: 客户, reason: "沉睡 20 天" });
    expect(r.ok).toBe(false);
    // chatRaw 里两道重发各自只管「一次」，叠起来是 3 次：超时那次 + 超时重发 + 502 重发
    expect(云端请求, `打到云端 ${云端请求} 次（其中上游 ${线.上游.length} 次）`).toBeLessThanOrEqual(2);
  });

  it("agent 退回 JSON 协议那条路（中转站不认 tools）：决策步上游一直 502，chatMessagesJSON 降级再来一轮，一步打了 4 次", async () => {
    const 线 = 接线({
      上游: (r) => {
        const k = 种类(r);
        // 中转站不认 tools：400 → agent 退回 JSON 协议（这是 a869c53 照旧放行的那一类）
        if (k === "决策") return 回JSON({ error: { message: "tools is not supported" } }, 400);
        return new Response("bad gateway", { status: 502 });
      },
    });
    const { result } = await 问AI("王同学现在怎么样了");
    expect(result?.ok).toBe(false);
    const JSON那几次 = 线.上游.filter((r) => 种类(r) === "JSON").length;
    // chatRaw：502 → 重发 502；抛到 chatMessagesJSON → 「降级重试」（它没学 chatJSON 那句「>=500 不再降级」）→ chatRaw 又 502 → 重发 502
    expect(JSON那几次, `JSON 协议那一步打了上游 ${JSON那几次} 次`).toBeLessThanOrEqual(2);
  });
});
