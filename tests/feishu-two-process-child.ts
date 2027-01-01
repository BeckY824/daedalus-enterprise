/** 双进程用例的子进程一侧（由 feishu-two-process.test.ts 起，配置见 feishu-two-process-child.config.ts）；本身不是独立用例 */
import { it, vi, expect } from "vitest";
import net from "node:net";
import readline from "node:readline";
const 开关 = new Map<string, boolean>([["feishu-inbound", true]]);
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { 代某人跑 } from "@/lib/auth";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 直写功能键 } from "@/lib/agent/direct-write";
import * as 提醒模块 from "@/lib/biz-core/reclaim-day";
开关.set(直写功能键, true);
it("子进程", async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const s = net.connect(Number(process.env.K_PORT)); const 说 = (o: object) => s.write(JSON.stringify(o) + "\n");
  let 门开: (() => void) | null = null; let 早开 = false; let 偏 = 0; const 真 = Date.now.bind(Date); vi.spyOn(Date, "now").mockImplementation(() => 真() + 偏);
  说({ 谁: process.env.K_NAME, pid: process.pid });
  await new Promise<void>((完) => { readline.createInterface({ input: s }).on("line", (l) => void (async () => {
    const m = JSON.parse(l);
    if (m.令 === "完") return 完();
    if (m.令 === "开门") { if (门开) { 门开(); 门开 = null; } else 早开 = true; return; }
    偏 = m.偏 ?? 0; 早开 = false;
    const 我 = { id: m.我, name: "测试销售", email: "me", role: "SALES", title: "" } as never;
    const 写 = async (c: unknown) => {
      if (m.卡门) { 说({ 到门: m.号 }); if (!早开) await new Promise<void>((r) => { 门开 = r; }); }
      return (await import("@/app/(app)/dashboard/apply")).applyProposal(c as never);
    };
    if (m.坏) vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    const r = m.直
      ? await 处理入站消息(m.行, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [m.卡] }), 写卡: (async (w: never, c: unknown) => 代某人跑(w, () => 以谁的身份(m.我, () => 写(c)))) as never, 回执发: async () => {}, 卡: { 不发卡: true } as never }).catch((e: Error) => ({ 抛: e.message }))
      : await 代某人跑(我, () => 以谁的身份(m.我, () => 挑客户写入({ id: m.我 } as never, m.行, m.客, 写 as never, m.项))).catch((e: Error) => ({ 抛: e.message }));
    说({ 完: m.号, r });
  })()); });
  s.end(); expect(1).toBe(1);
}, 600_000);
