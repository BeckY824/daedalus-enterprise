/**
 * 长对话考题 15 段（真接口）：前面各轮用写死的编造文本，只有最后一问调真模型，走 /api/ai/stream 真入口，上文照首页的取法带。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）。跑法（口令只在子进程里读）：
 *   ( set -a; source ~/CRM/ent-demo-data/测试密钥.txt; set +a; X3_OUT=<输出目录> python3 ~/Opensource_CRM/.claude/skills/crm-start/scripts/testq.py run <副本> <任务号> vitest tests/ai-eval/x3-long.eval.test.ts )
 * 变量：X3_OUT 输出目录（成绩.txt / 成绩.json）；X3_TIMES 每段次数(默认 2)；X3_PAR 并发(5)；X3_ONLY=1,8 只跑这些段；X3_SELFTEST=1 不调模型，只核判分和造数。
 */
import { describe, it, expect, vi, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_CROSS_REQ_CACHE = "0";
  return { user: { id: "", name: "", email: "x@x", role: "SALES", title: "", avatar: null }, 票: "" };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "crm_session" && mocks.票 ? { value: mocks.票 } : undefined), getAll: () => [], has: () => false }), headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { AI_LIMIT, AI_WINDOW_MS } from "@/lib/ai-quota";
import { POST } from "@/app/api/ai/stream/route";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 挑带上文 } from "@/lib/agent/carry-turns";
import { 基准 } from "./x3-bank/时钟";
import { 判, 全部轮, 题表, type 长题 } from "./x3-long/题";
import { 造长世界 } from "./x3-long/世界";

/** 首页取上文的那一步（useHomeTurns.收集上下文 末尾）。首页换了取法，这里跟着换 */
const 带上文 = (t: 长题) => 挑带上文(全部轮(t).map(([q, a]) => ({ q, a })), t.问);

const 次数 = Number(process.env.X3_TIMES ?? 2);
const 并发 = Number(process.env.X3_PAR ?? 5);
const 要跑 = 题表.filter((t) => !process.env.X3_ONLY || process.env.X3_ONLY.split(",").map(Number).includes(t.号));

async function 登录(人: { id: string; name: string }) {
  mocks.user = { ...mocks.user, ...人 };
  mocks.票 = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(人.id).sign(new TextEncoder().encode(readSecret()));
}

async function 问一次(t: 长题): Promise<string> {
  // 产品按人限次照常开着：钉住的时钟每问往前拨一格
  vi.setSystemTime(vi.getMockedSystemTime()!.getTime() + Math.ceil(AI_WINDOW_MS / (AI_LIMIT - 并发 - 1)) + 1000);
  const res = await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question: t.问, history: 带上文(t), 入口: "首页AI框" }) }));
  if (!res.ok) throw new Error(`接口 ${res.status}`);
  const 事件 = (await res.text()).split("\n\n").filter((s) => s.startsWith("data: ")).map((s) => JSON.parse(s.slice(6)));
  const 果 = 事件.find((e) => e.type === "result");
  if (!果?.ok) throw new Error(`回答失败：${果?.error ?? "没有结果"}`);
  const r = 果.answer;
  // 卡片里写的字也是答的一部分（给客户的话、要记的内容）
  return r.proposals?.length ? `${r.text}\n卡：${JSON.stringify(r.proposals.map((p: Record<string, unknown>) => ({ ...p, id: undefined, customerId: undefined })))}` : r.text;
}

afterAll(async () => { vi.useRealTimers(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe.skipIf(!process.env.X3_SELFTEST && !process.env.LLM_API_KEY)("麦麦长对话考题", () => {
  it("判分自检：标准答案判对，故意答错判错", () => {
    expect(题表.map((t) => t.号)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(题表.filter((t) => 判(t, t.对).length).map((t) => `${t.号} ${判(t, t.对).join("、")}`)).toEqual([]);
    expect(题表.flatMap((t) => t.错.filter((s) => !判(t, s).length).map((s) => `${t.号} 错答判过：${s}`))).toEqual([]);
  });
  it("题面自检：每段 12 到 20 轮，要紧的话在开头几轮", () => {
    for (const t of 题表) {
      const 轮 = 全部轮(t).length + 1;
      expect(轮, `第 ${t.号} 段`).toBeGreaterThanOrEqual(12);
      expect(轮, `第 ${t.号} 段`).toBeLessThanOrEqual(20);
      expect(t.开头.length).toBeLessThanOrEqual(3);
    }
  });
  it("造数自检：自己的客户查得到，同事的看不到", async () => {
    const { 我 } = await 造长世界();
    const 名 = await 以谁的身份(我.id, async () => (await prisma.customer.findMany({ select: { name: true } })).map((c) => c.name));
    expect(名).toEqual(expect.arrayContaining(["松果文具", "云杉家居", "蓝鲸五金"]));
    expect(名).not.toContain("海棠灯饰");
  });
  it.skipIf(!!process.env.X3_SELFTEST)("真模型", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(基准.getTime() + 10 * 3600_000) });
    const { 我 } = await 造长世界();
    await 登录(我);
    type 次 = { 挂?: string; 过: boolean; 错: string[]; 答: string };
    const 果 = 要跑.map((t) => ({ t, 次: [] as 次[] }));
    // 一遍跑完再跑下一遍
    for (let i = 0; i < 次数; i++) {
      let 下 = 0;
      await Promise.all(Array.from({ length: 并发 }, async () => {
        while (下 < 果.length) {
          const x = 果[下++];
          try {
            const 答 = await 问一次(x.t), 错 = 判(x.t, 答);
            x.次[i] = { 过: !错.length, 错, 答 };
          } catch (e) { x.次[i] = { 挂: String(e).slice(0, 200), 过: false, 错: [], 答: "" }; }
        }
      }));
    }
    const 结论 = (次们: 次[]) => 次们.some((c) => c.挂) ? "没跑成" : 次们.every((c) => c.过) ? "过" : 次们.some((c) => c.过) ? "不稳" : "不过";
    const 数 = (k: string) => 果.filter((x) => 结论(x.次) === k).length;
    const 头 = `长对话考题：${果.length} 段，每段 ${次数} 次，过 ${数("过")}，不过 ${数("不过")}，不稳 ${数("不稳")}，没跑成 ${数("没跑成")}；模型 ${process.env.LLM_MODEL ?? "(默认)"}`;
    const 行 = [头, ...果.map((x) => `${String(x.t.号).padStart(2, "0")} ${结论(x.次)} ${x.次.filter((c) => c.过).length}/${x.次.length}｜${x.t.类}｜${x.次.map((c) => c.挂 ?? (c.错.join("、") || "过")).join(" ‖ ")}`)];
    const 目录 = process.env.X3_OUT || path.join(os.tmpdir(), "x3-long");
    fs.mkdirSync(目录, { recursive: true });
    fs.writeFileSync(path.join(目录, "成绩.txt"), 行.join("\n") + "\n");
    fs.writeFileSync(path.join(目录, "成绩.json"), JSON.stringify(果.map((x) => ({ 号: x.t.号, 结论: 结论(x.次), 次: x.次 })), null, 1));
    console.log(行.join("\n"));
  }, 900_000);
});
