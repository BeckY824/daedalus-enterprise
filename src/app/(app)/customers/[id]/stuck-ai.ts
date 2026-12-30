/**
 * 找卡点（T-1151）：从这位客户我看得到的沟通里找出卡在哪。只回结果、不写业务表；记卡点仍走发布卡点。
 * 取数和智能总结同一段（brief-load.ts）。不带 "use server"：只给流式接口 mode:"stuck" 调。
 */
import { recordAiUse, 简报名 } from "@/lib/ai-usage";
import { AI客户输入错误 } from "@/lib/ai-input";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { stepStart, stepDone, type Emit } from "@/lib/ai-steps";
import { formatTimeline } from "@/lib/ai-context";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 全称或显名 } from "@/lib/enterprise/customer-title";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 看全部 } from "@/lib/enterprise/visibility";
import { 有规矩 } from "@/lib/house-rules";
import { chatJSON } from "@/lib/llm";
import { prisma } from "@/lib/prisma";
import { 发卡点判断, 原因字典, 能写卡点 } from "@/lib/project/blocker";
import { 卡点类型们, 影响等级们, 描述上限 } from "@/lib/project/blocker-rules";
import { dayjs, 现在带周几 } from "@/lib/utils";
import { 取简报材料 } from "./brief-load";

/** 沟通 = 真会挂上去的那条（开头取打过码的材料）；别处 = 它不是原话那条 */
type 可记项 = { 项目id: string; 项目名: string; 沟通id: string; 沟通: { id: string; occurredAt: string; content: string }; 别处: boolean };
export type 卡点线索 = {
  话: string;
  原话: string;
  日期: string;
  /** 模型给的不在档位里就是空串 */
  类型: string;
  影响: string;
  /** 原因名（发布卡点收的是名字），只留字典里启用的 */
  原因: string[];
  资源: string;
  可记: 可记项[];
  /** 原话所在的项目名；我看不到、没挂项目时不给 */
  出处项目?: string;
  /** 可记为空时说是哪一种。看不到的项目一律归「无可记」，不提存在；停用 = 我这个身份记不了卡点 */
  不能记?: "没项目" | "无可记" | "不归我" | "公海" | "已结束" | "没沟通" | "停用";
};
type 回执 = { ok: true; 们: 卡点线索[] } | { ok: false; error: string };

export async function 找卡点(customerId: string, emit?: Emit): Promise<回执> {
  const error = AI客户输入错误({ customerId });
  if (error) return { ok: false, error };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  if (!有规矩("跟进") || !(await getBusiness()).projectMode) return { ok: false, error: "没有开启卡点功能" };
  const user = await requireUser();
  const b = await getBusiness();
  const 不存在 = { ok: false as const, error: `${b.customer}不存在` };
  if (await 别线公海只读(user, customerId)) return 不存在;

  stepStart(emit, "load", "读取记录");
  const 材料 = await 取简报材料(user, customerId);
  if (材料.状 === "无客户") return 不存在;
  if (材料.状 === "无沟通") return { ok: true, 们: [] };
  const { customer, followUps } = 材料;
  // 只有「打了电话」这类几个字的，没有可找的：不调模型、不扣次数
  if (followUps.reduce((n, f) => n + f.content.trim().length + (f.source?.text.trim().length ?? 0), 0) < 20) return { ok: true, 们: [] };
  const wait = consumeUserAiQuota(user);
  if (wait !== null) return { ok: false, error: `AI 调用太频繁，请 ${wait} 秒后再试` };
  stepDone(emit, "load", "读取记录", `${followUps.length} 条跟进`);

  return 计量回执(计量调用({ 入口: "ai-brief", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-brief") }, async (): Promise<回执> => {
    stepStart(emit, "think", "找卡点");
    const 启用原因 = (await 原因字典()).filter((r) => r.status === "启用").map((r) => r.name);
    const 类型们 = 卡点类型们.filter((t) => t !== "暂无卡点");
    const prompt = `现在时间：${现在带周几()}
你要从下面的跟进时间线里找出这个${b.customer}的项目现在卡在哪，最多 3 条。

【跟进时间线（新→旧，每条前面的 [编号] 是它的引用号；带「原文」的是当时的聊天记录原话）】
${formatTimeline(followUps, { numbered: true })}

请输出严格 JSON：
{"stuck":[{"point":"卡在哪，40 字以内","quote":"从某一条记录里逐字抄下的一段原话","record":1,"type":"","impact":"","reasons":[""],"resource":"需要什么资源支持，没有就空字符串"}]}

规则：只基于上面的记录，禁止编造；quote 必须逐字抄自第 record 条记录，不得改写；没有卡点就给 {"stuck":[]}。
type 只能取：${类型们.join("/")}
impact 只能取：${影响等级们.join("/")}
reasons 只能从这些里选：${启用原因.join("、")}`;

    try {
      const raw = (await chatJSON(prompt, { timeoutMs: 120_000, feature: "brief" })) as { stuck?: unknown } | null;
      if (!Array.isArray(raw?.stuck)) throw new Error("AI 这次没回出卡点，请重试");
      const 文 = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      const 去空白 = (s: string) => s.replace(/\s+/g, "");
      const 对上的: { 线索: Omit<卡点线索, "可记" | "不能记" | "出处项目">; 出处: string }[] = [];
      for (const x of raw.stuck as Record<string, unknown>[]) {
        const 原话 = 文(x?.quote);
        const f = followUps[Number(x?.record) - 1];
        const 引 = 去空白(原话);
        if (!f || 引.length < 4) continue;
        // 时间线把原文的换行写成「 / 」，模型照着抄的也算对得上
        const 原文 = f.source?.text ?? "";
        if (![f.title ?? "", f.content, 原文, 原文.replace(/\n+/g, " / ")].some((s) => 去空白(s).includes(引))) continue;
        对上的.push({
          出处: f.id,
          线索: {
            话: 文(x.point).slice(0, 80),
            原话,
            日期: dayjs(f.occurredAt).format("MM-DD"),
            类型: (类型们 as readonly string[]).includes(文(x.type)) ? 文(x.type) : "",
            影响: (影响等级们 as readonly string[]).includes(文(x.impact)) ? 文(x.impact) : "",
            原因: [...new Set(Array.isArray(x.reasons) ? x.reasons.map(文) : [])].filter((n) => 启用原因.includes(n)),
            资源: 文(x.resource).slice(0, 描述上限),
          },
        });
        if (对上的.length === 3) break;
      }

      // 模型给了条目、原话一条都没对上：是没办成，不能说成没卡点
      if (raw.stuck.length && !对上的.length) return { ok: false, error: "这次找到的说法和沟通原文对不上，请重试" };

      // 能记到哪个项目：同发布卡点的判断；出处沟通在这个项目上就用它，否则用该项目最近一条可见沟通
      const 能写 = await 能写卡点(user.id);
      const 判 = 能写 ? await 发卡点判断({ id: user.id, role: user.role }) : null;
      const 见 = await prisma.project.findMany({ where: 材料.口.项目({ customerId }), select: { id: true, name: true, ownerId: true, pooledAt: true, result: true } });
      const 项目们 = 判 ? 见.filter(判) : [];
      const 找沟通 = (projectId: string, id?: string) =>
        prisma.followUp.findFirst({
          where: 材料.口.沟通({ ...(id ? { id } : {}), customerId, projectNode: { projectId } }, 材料.可见跟进),
          orderBy: { occurredAt: "desc" },
          select: { id: true, occurredAt: true },
        });
      const 最近 = new Map(await Promise.all(项目们.map(async (p) => [p.id, await 找沟通(p.id)] as const)));
      const 为何不能: () => Promise<NonNullable<卡点线索["不能记"]>> = async () => {
        if (项目们.length) return "没沟通";
        if (!能写) return "停用";
        if (见.some((p) => !p.pooledAt && !p.result)) return "不归我";
        if (见.some((p) => p.pooledAt)) return "公海";
        if (见.length) return "已结束";
        return (await 看全部(() => prisma.project.count({ where: { customerId } }))) ? "无可记" : "没项目";
      };
      const 们: 卡点线索[] = [];
      for (const { 线索, 出处 } of 对上的) {
        const 挂 = await prisma.followUpProject.findUnique({ where: { followUpId: 出处 }, select: { projectId: true } });
        const 出处项目 = 见.find((p) => p.id === 挂?.projectId)?.name;
        const 可记: 可记项[] = [];
        for (const p of 项目们) {
          const f = (await 找沟通(p.id, 出处)) ?? 最近.get(p.id);
          if (!f) continue;
          // 只用打过码的材料里的正文；太早、不在材料里的不带正文
          const 文字 = followUps.find((x) => x.id === f.id)?.content || "这个项目最近一条沟通";
          可记.push({ 项目id: p.id, 项目名: p.name, 沟通id: f.id, 沟通: { id: f.id, occurredAt: f.occurredAt.toISOString(), content: 文字 }, 别处: f.id !== 出处 });
        }
        们.push({ ...线索, ...(出处项目 ? { 出处项目 } : {}), 可记, ...(可记.length ? {} : { 不能记: await 为何不能() }) });
      }
      stepDone(emit, "think", "找卡点");
      await recordAiUse(user, "brief", `AI 找卡点（${b.customer}「${全称或显名(customer)}」）`, customerId);
      return { ok: true, 们 };
    } catch (e) {
      return { ok: false, error: (e instanceof Error ? e.message : "简报生成失败，请稍后重试").replaceAll("简报", 简报名()) };
    }
  }));
}
