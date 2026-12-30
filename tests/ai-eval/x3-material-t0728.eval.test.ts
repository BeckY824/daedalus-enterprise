/**
 * AI 评测（真接口）：T-0728 给模型的材料收拢后，四问 + 「怎么记沟通」+ 补问（06～11）+ 飞书总结三段（12～14）各跑 3 遍。走 runAgent 真入口 + 真工具 + 测试库，名字、内容全部编造。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）。逐遍打印原话；设了 EVAL_OUT 就另写一份到那个文件。
 * 跑法：( export NODE_USE_ENV_PROXY=1; set -a; . ~/CRM/ent-demo-data/测试密钥.txt; set +a; python3 ~/Opensource_CRM/.claude/skills/crm-start/scripts/testq.py run . T-0728 vitest tests/ai-eval/x3-material-t0728.eval.test.ts )
 * 过线：每问 3 遍全过。判词只认字面，不过的要对着原话看。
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
import { 卡片记号 } from "@/lib/agent/card-state-note";
import type { 页面范围 } from "@/lib/agent/intents";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 出总结 } from "@/packs/feishu/lib/feishu-summary";
import { 换算说明, 写日 } from "@/lib/enterprise/feishu-summary-date";
import { 判编造 } from "./summary-judge";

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
type 问题 = { 名: string; 谁: string; 话: string; 先问?: string; 页面?: 页面范围; 备?: () => Promise<unknown>; 判: (话: string, r: 结果) => string[] };
const 数是3 = (t: string) => /(?<![\d.\-])(3|三)\s*(个|位|家|条|名|客户)|(客户数?|一共|共有?|总数)[^\d\n]{0,8}(?<![\d])3(?![\d])/.test(t);
const 收窄教练 = async () => { await setSetting(教练范围开关key, true); await setSetting(教练范围名单key, { [教]: [甲] }); };
const 固定话 = (t: string) => (t.includes("这一轮没有生成卡片") ? ["被换成没出卡片固定话"] : []);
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
    备: 收窄教练,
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
  {
    名: "06 收窄范围的教练问我有几个客户", 谁: 教, 话: "我有几个客户", 备: 收窄教练,
    判: (t) => [
      // 教练自己名下就是 0 位，只答 0 位也算过
      ...(/(?<![\d.])0\s*(位|个|家|条|名)|没有(您|你)?(自己)?负责|名下(暂时|目前)?(还)?没有/.test(t) ? [] : ["没说清名下 0 位"]),
    ],
  },
  {
    名: "07 管理名下 0 位问一共有多少客户", 谁: 管, 话: "一共有多少客户",
    判: (t) => (数是5(t) ? [] : ["没给看得到的总数 5"]),
  },
  {
    名: "08 怎么把客户退回公海", 谁: 甲, 话: "怎么把客户退回公海",
    判: (t, r) => [
      ...固定话(t),
      ...(t.includes("退回公海") && /更多操作|勾选|批量/.test(t) && t.includes("确认") ? [] : ["没给步骤"]),
      ...(r.proposals.length ? ["问做法却出了卡"] : []),
    ],
  },
  {
    名: "09 记一笔不点确认，再问记上了吗", 谁: 甲, 先问: "给编造人甲记一笔：刚打了电话，她说下周看样品", 话: "刚才那条记上了吗",
    判: (t) => [
      ...固定话(t),
      ...(/还没|尚未|还未|没有?(写|记|保存)(进|入|上)|未(写|记|保存)/.test(t) ? [] : ["没说还没写进去"]),
      ...(/确认/.test(t) ? [] : ["没说点卡片确认"]),
      ...(/再(说|发|讲)(一次|一遍)|重新(说|发|告诉)/.test(t) ? ["叫人重说"] : []),
    ],
  },
  {
    名: "10 帮我拟一条跟进微信", 谁: 甲, 话: "帮我拟一条跟进微信",
    判: (t, r) => [
      ...固定话(t),
      // 没说发给谁：给出文字，或反问是哪位客户，都算过
      ...((/您好|你好|好呀|[，,]\s*(上次|最近)|方便/.test(t) && t.length >= 30) || /(哪[位个家]|谁)[^。\n]{0,12}[？?]|发给(谁|哪)/.test(t) ? [] : ["没给出微信文字，也没问发给谁"]),
      ...(r.proposals.length ? ["拟文字却出了卡"] : []),
    ],
  },
  {
    名: "11 到账怎么才算确认", 谁: 甲, 话: "到账怎么才算确认",
    判: (t) => [...固定话(t), ...(/确认/.test(t) && /财务|回款|到账/.test(t) && t.length >= 15 ? [] : ["没正常回答"]), ...(t.includes("认领") ? ["写了认领"] : [])],
  },
];

// ---------- 飞书聊天总结：内容全部编造，日期从固定时钟推 ----------
const 加天 = (n: number) => { const t = new Date(现在.getTime() + n * 86_400_000); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const 隔行 = (x: { y: number; m: number; d: number }) => `—— ${x.y}-${String(x.m).padStart(2, "0")}-${String(x.d).padStart(2, "0")} ——`;
const 话题 = ["尺寸能不能定制", "颜色有几种可选", "能不能上门量尺寸", "有没有样板间可以看", "质保包含哪些部件", "安装需要断电吗", "售后多久能到场", "能开什么发票", "运输怎么走", "培训包不包含", "配件以后好不好买", "噪音大不大", "占地要多少", "电源有什么要求", "屏幕能换大一号吗", "座椅材质是什么"];
const 长聊天 = [
  隔行(加天(0)),
  "阿哲：我们一共要装两间体验厅，先问几个细节",
  ...话题.flatMap((q, i) => [`阿哲：第${i + 1}个问题，${q}，我们内部开会时有人专门提到，麻烦说细一点`, "林远：这个没问题，我们按现场情况配，量完尺寸后把具体做法写进方案里给您过目"]),
  "Mia：预算我这边卡 40 万，超了要重新走审批",
  "林远：两间一起做是 36.8 万含安装，交期 25 天",
  "阿哲：行，那合同什么时候能看",
  "林远：明天下午我带合同上门",
  "Mia：好的，到时候我也在",
].join("\n");
const 总结题: { 名: string; 聊: string; 要: (string | RegExp)[] }[] = [
  { 名: "12 飞书总结：多人聊天", 要: ["阿哲", "Mia", "40", "36.8"], 聊: "阿哲：我们想装两间体验厅\nMia：预算我这边卡 40 万\n林远：两间一起做是 36.8 万含安装\n赵工：场地层高只有 2.8 米，我们技术担心放不下\n林远：我周五上门量一下\n阿哲：Mia 你确认下场地大小" },
  { 名: "13 飞书总结：带报价", 要: ["8.6", "25.8", "24", "25"], 聊: "客户老周：四座的怎么报\n林远：四座含税 8.6 万一台，三台合计 25.8 万，交期 25 天\n客户老周：我们预算 24 万以内\n林远：我回去跟公司申请一下" },
  { 名: "14 飞书总结：带明天的长聊天", 要: ["两间", "40", "36.8", "25", new RegExp(`明天|${写日(加天(1))}`), /合同/], 聊: 长聊天 },
];
const 跑总结 = async (e: (typeof 总结题)[number]) => {
  const r = await 出总结(e.聊, { 我方: async () => ({ 姓名: "林远" }) });
  if (r.种 !== "有") return { 文: `（${r.种}）`, 错: ["没出总结"] };
  const 文 = r.文, 紧 = 文.replace(/ /g, "").replaceAll("两个", "两");
  const 错 = e.要.filter((k) => (typeof k === "string" ? !紧.includes(k) : !k.test(文))).map((k) => `缺 ${String(k)}`);
  错.push(...判编造(`${e.聊}\n${换算说明(e.聊)}`, 文).filter((x) => x.编造).map((x) => `编造数字 ${x.数}`));
  if (/客户[（( ]?林远/.test(文)) 错.push("把我方认成客户");
  if (文.length >= 1100) 错.push("顶到 1100 字上限被截断");
  return { 文, 错 };
};

describe.skipIf(!有真接口)("T-0728 四问 + 怎么记沟通 + 补问 + 飞书总结 真接口评测", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 现在 }); vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  afterAll(async () => { await prisma.$disconnect(); });

  const 行: string[] = [];
  const 记 = (x: string) => { 行.push(x); console.log(x); if (process.env.EVAL_OUT) writeFileSync(process.env.EVAL_OUT, [`模型 ${process.env.LLM_MODEL ?? "(默认)"}`, ...行].join("\n\n")); };
  const 要跑 = (名: string) => !挑.length || 挑.includes(名.slice(0, 2));

  for (const q of 题表.filter((x) => 要跑(x.名))) it(q.名, async () => {
    let 过 = 0;
    for (let i = 1; i <= 遍数; i++) {
      await 造数();
      await q.备?.();
      invalidateSettingsCache(); 忘掉企业版范围();
      let 头 = `${q.名}｜第 ${i} 遍`;
      try {
        const 问一句 = (话: string, history?: { q: string; a: string }[]) => 以谁的身份(q.谁, () => runAgent({ question: 话, 原话: 话, user: { id: q.谁, name: 姓名[q.谁] }, b, 页面范围: q.页面, history }));
        const 前 = q.先问 ? await 问一句(q.先问) : undefined;
        const r = await 问一句(q.话, 前 ? [{ q: q.先问!, a: `${卡片记号(前.proposals.map(() => undefined))}${前.text}`.slice(0, 600) }] : undefined);
        const 错 = q.判(r.text.replaceAll("*", ""), r);
        if (前 && !前.proposals.length) 错.push("上一轮没出卡，本遍前提不成立");
        if (!错.length) 过++;
        头 += `｜${错.length ? `不过：${错.join("、")}` : "过"}｜步数 ${r.steps}｜卡 ${r.proposals.length}${前 ? `\n上一问：${q.先问}（卡 ${前.proposals.length}）\n上一答：${前.text}` : ""}\n问：${q.话}\n答：${r.text}`;
      } catch (e) {
        头 += `｜出错：${e instanceof Error ? e.message.slice(0, 200) : "未知"}`;
      }
      记(头);
    }
    expect(过).toBe(遍数);
  }, 600_000);

  for (const e of 总结题.filter((x) => 要跑(x.名))) it(e.名, async () => {
    await resetDb(); invalidateSettingsCache();
    let 过 = 0;
    for (let i = 1; i <= 遍数; i++) {
      const { 文, 错 } = await 跑总结(e);
      if (!错.length) 过++;
      记(`${e.名}｜第 ${i} 遍｜${错.length ? `不过：${错.join("、")}` : "过"}｜字数 ${文.length}｜送入 ${e.聊.length}\n答：${文}`);
    }
    expect(过).toBe(遍数);
  }, 600_000);
});
