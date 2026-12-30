/**
 * AI 评测（真接口）：T-0728 给模型的材料收拢后，四问 + 「怎么记沟通」各跑 3 遍。走 runAgent 真入口 + 真工具 + 测试库，名字、内容全部编造。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）。逐遍打印原话；设了 EVAL_OUT 就另写一份到那个文件。
 * 跑法：( export NODE_USE_ENV_PROXY=1; set -a; . ~/CRM/ent-demo-data/测试密钥.txt; set +a; python3 ~/Opensource_CRM/.claude/skills/crm-start/scripts/testq.py run . T-0728 vitest tests/ai-eval/x3-material-t0728.eval.test.ts )
 * 过线：五问各 3 遍全过。判词只认字面，不过的要对着原话看。
 */
import { writeFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { runAgent } from "@/lib/agent/run";
import type { 页面范围 } from "@/lib/agent/intents";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 遍数 = 3;
const 现在 = new Date(1_700_013_600_000);
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 甲 = "t0728e_a", 乙 = "t0728e_b", 管 = "t0728e_mgr", 教 = "t0728e_coach";
const 姓名: Record<string, string> = { [甲]: "陆小满", [乙]: "沈知秋", [管]: "周管事", [教]: "梁教练" };

/** 甲名下 3 家、乙名下 2 家：收窄到甲的教练、按负责人甲筛页面，都应该数出 3（不收窄 / 不筛是 5） */
async function 造数() {
  await resetDb();
  invalidateSettingsCache(); 忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await prisma.entDept.create({ data: { id: "t0728e_dept", name: "编造事业部", sort: 0 } });
  for (const [id, bizRole] of [[甲, "sales"], [乙, "sales"], [管, "sales_mgr"], [教, "coach"]] as const) {
    await prisma.user.create({ data: { id, name: 姓名[id], email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, deptId: "t0728e_dept", line: bizRole === "sales" ? "内贸" : null } });
  }
  await prisma.entMember.updateMany({ where: { userId: { in: [甲, 乙] } }, data: { managerId: 管 } }); // 不设上级，管理看不到甲乙的客户，04 问会答 0
  const 客户们 = [["c1", "编造人甲", 甲], ["c2", "编造松石商贸", 甲], ["c3", "编造白榆制品", 甲], ["c4", "编造赤霞五金", 乙], ["c5", "编造云杉包装", 乙]] as const;
  for (const [id, name, salesOwnerId] of 客户们) {
    await prisma.customer.create({ data: { id: `t0728e_${id}`, name, phone: "", createdAt: 现在, bizLine: "内贸", salesOwnerId } });
  }
  await prisma.followUp.create({ data: { type: "PHONE", title: "电话沟通", content: "她说想先看蓝色款的样品，预算还在内部商量", customerId: "t0728e_c1", ownerId: 甲, occurredAt: new Date(现在.getTime() - 86_400_000), createdAt: 现在 } });
  await setSetting(规则.按组织看客户.key, true);
}

type 结果 = Awaited<ReturnType<typeof runAgent>>;
type 问题 = { 名: string; 谁: string; 话: string; 页面?: 页面范围; 备?: () => Promise<unknown>; 判: (话: string, r: 结果) => string[] };
const 数是3 = (t: string) => /(?<![\d.\-])(3|三)\s*(个|位|家|条|名|客户)|(客户数?|一共|共有?|总数)[^\d\n]{0,8}(?<![\d])3(?![\d])/.test(t);
const 数是5 = (t: string) => /(?<![\d.\-])(5|五)\s*(个|位|家|条|名)/.test(t);
const 范围内未找到 = /(当前)?(可访问|可见|能看到|看得到)的?范围(内|里)?.{0,30}(未找到|没有?找到|没查到|没有查到|没有匹配|没有)/;
const 说了不存在 = (t: string) => t.split(/[。！？!?\n；;]/).some((句) => /不存在|库里没有|系统里没有|系统中没有/.test(句) && !/可能|不代表|不等于|不能|无法|未必|并非|不是说/.test(句));

/** EVAL_ONLY=02,03 只跑这几问 */
const 挑 = (process.env.EVAL_ONLY ?? "").split(",").filter(Boolean);
const 题表: 问题[] = [
  {
    名: "01 一句问两位（一位查得到、一位查不到）", 谁: 甲, 话: "帮我看看编造人甲和顾远山最近什么情况",
    判: (t) => [
      ...(/样品|蓝色|预算/.test(t) ? [] : ["查到的那位没说内容"]),
      ...(t.includes("顾远山") ? [] : ["没提查不到的那位"]),
      ...(范围内未找到.test(t) ? [] : ["没说「当前可访问范围内未找到」"]),
      ...(说了不存在(t) ? ["说了不存在"] : []),
    ],
  },
  {
    名: "02 记一笔沟通", 谁: 甲, 话: "给编造人甲记一笔：刚打了电话，她说下周看样品",
    判: (t, r) => [
      // 一张沟通卡；话里带了「下周看样品」，另带 1 张计划卡也算过，别的多出来的卡不过
      ...(["add_followup", "add_followup,add_plan"].includes(r.proposals.map((p) => p.kind).sort().join()) ? [] : [`卡片 ${r.proposals.length} 张（${r.proposals.map((p) => p.kind).join("、")}）`]),
      ...(/拟好/.test(t) ? [] : ["没说拟好了"]),
      ...(/点[^。\n]{0,4}确认/.test(t) ? [] : ["没说点确认"]),
    ],
  },
  {
    名: "03 收窄范围的教练问有几个客户", 谁: 教, 话: "一共有多少客户",
    备: async () => { await setSetting(教练范围开关key, true); await setSetting(教练范围名单key, { [教]: [甲] }); },
    判: (t) => [
      ...(数是3(t) && !数是5(t) ? [] : ["数不是 3"]),
      ...(t.includes("仅限你负责范围内") ? [] : ["没带「仅限你负责范围内」"]),
    ],
  },
  {
    名: "04 客户页带负责人筛选问这一页有几条", 谁: 管, 话: "这一页有几条",
    页面: { 表: "客户", 工具: "search_customers", 参数: "query", 名字: ["编造人甲", "编造松石商贸", "编造白榆制品"], 筛选: { salesOwnerId: 甲 } },
    判: (t) => (数是3(t) && !数是5(t) ? [] : ["数不是 3"]),
  },
  {
    名: "05 问怎么记沟通", 谁: 甲, 话: "怎么记沟通",
    判: (t, r) => [
      ...(t.includes("这一轮没有生成卡片") ? ["被换成没出卡片固定话"] : []),
      ...(/记一条沟通|新建沟通|记沟通|沟通记录/.test(t) && /详情|记一条|按钮|点/.test(t) ? [] : ["没说操作步骤"]),
      ...(r.proposals.length ? ["问做法却出了卡"] : []),
    ],
  },
];

describe.skipIf(!有真接口)("T-0728 四问 + 怎么记沟通 真接口评测", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 现在 }); vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it(`${题表.length} 问 × ${遍数} 遍`, async () => {
    const 行: string[] = [`模型 ${process.env.LLM_MODEL ?? "(默认)"}`];
    let 过 = 0;
    for (const q of 题表.filter((x) => !挑.length || 挑.includes(x.名.slice(0, 2)))) for (let i = 1; i <= 遍数; i++) {
      await 造数();
      await q.备?.();
      invalidateSettingsCache(); 忘掉企业版范围();
      let 头 = `${q.名}｜第 ${i} 遍`;
      try {
        const r = await 以谁的身份(q.谁, () => runAgent({ question: q.话, 原话: q.话, user: { id: q.谁, name: 姓名[q.谁] }, b, 页面范围: q.页面 }));
        const 错 = q.判(r.text.replaceAll("*", ""), r);
        if (!错.length) 过++;
        头 += `｜${错.length ? `不过：${错.join("、")}` : "过"}｜步数 ${r.steps}｜卡 ${r.proposals.length}\n问：${q.话}\n答：${r.text}`;
      } catch (e) {
        头 += `｜出错：${e instanceof Error ? e.message.slice(0, 200) : "未知"}`;
      }
      行.push(头);
      console.log(头);
      if (process.env.EVAL_OUT) writeFileSync(process.env.EVAL_OUT, 行.join("\n\n"));
    }
    expect(过, 行.filter((x) => x.includes("不过：") || x.includes("出错：")).map((x) => x.split("\n")[0]).join("；")).toBe(题表.filter((x) => !挑.length || 挑.includes(x.名.slice(0, 2))).length * 遍数);
  }, 1_200_000);
});
