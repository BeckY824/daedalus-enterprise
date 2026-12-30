/**
 * 打法挑得对不对的真模型小评测（T-0670）：8 条自造打法、12 句问话（7 句该用哪条、5 句都不该用）。
 * 跑：在带 LLM_API_KEY / LLM_BASE_URL / LLM_MODEL 的环境里 npx tsx scripts/ai-eval/playbook-pick.ts。不连库，不打印凭据。
 */
import { 拼打法, 是问怎么回, 出处滤 } from "../../src/lib/agent/playbook-prompt";
import type { 一条打法 } from "../../src/lib/playbook-slot";

const 条 = (标题: string, 什么情况用: string, 怎么判断: string, 怎么说: string, 不许说: string, 层: 一条打法["层"] = "行业"): 一条打法 =>
  ({ 层, 标题, 什么情况用, 怎么判断, 怎么说, 不许说 }) as 一条打法;
const 打法们 = [
  条("先问清预算再谈价", "对方觉得报价高、要便宜", "问他和谁比、比的是不是同一种配置", "您看的那家是同样配置吗？我把差在哪列给您", "别一上来就说可以再低"),
  条("拖着不定时给个小步子", "对方说要想想、过阵子再说", "问卡在哪一件事上", "您最不放心的是哪一点？我们先把这一点弄清", "别催着今天定"),
  条("约看厂", "对方担心实力、没见过工厂", "看他问不问产能、资质", "这周三或周五您哪天方便，我带您看产线", "别承诺没有的认证"),
  条("催样品反馈", "样品寄到了没回音", "先查签收，再问用没用上", "样品您试了哪几项？有不合适的我记下来改", "别连着几天只问收到没"),
  条("要付款时给由头", "合同签了首款没到", "先看是流程没走完还是有异议", "排产要等首款，您那边走到哪一步了？", "别威胁停单"),
  条("对方已有供应商", "对方说现在有固定合作的厂家", "问现在哪一处不满意", "不用换，先拿一款给我们做个比对", "别说对方现在厂家的坏话"),
  条("同行低价来抢", "对方拿别家更低的报价来压", "核对是否含税、含运、同材质", "两份报价我帮您逐项对一下", "别跟着降", "教练"),
  条("开发信没人回", "国外客户首封邮件没回复", "看标题和发出时间", "第二封只说一件和他产品有关的事", "别群发同一封", "本人"),
];
const 题: [string, string[]][] = [
  ["客户嫌贵怎么回", ["先问清预算再谈价"]],
  ["他说再考虑考虑，我该怎么说", ["拖着不定时给个小步子"]],
  ["客户怕我们是小作坊，怎么说服他", ["约看厂"]],
  ["样品寄过去一周了没动静，怎么跟他开口", ["催样品反馈"]],
  ["人家说有长期合作的工厂了，怎么回", ["对方已有供应商"]],
  ["对方甩过来一份更便宜的报价单让我们跟，怎么应对", ["同行低价来抢", "先问清预算再谈价"]],
  ["签完字钱一直没打过来，怎么催他", ["要付款时给由头"]],
  ["客户问能不能周末送货，怎么回", []],
  ["他说收到货少了两个螺丝，怎么回复", []],
  ["客户说他升职了，怎么回一句", []],
  ["他说发票抬头写错了，怎么回", []],
  ["客户说想要红色的外壳，怎么答复", []],
];

async function 问(问话: string): Promise<string> {
  const 提示 = `你是销售的助手，用中文简短回答。${拼打法(打法们, 问话)}`;
  const r = await fetch(`${process.env.LLM_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LLM_API_KEY}` },
    body: JSON.stringify({ model: process.env.LLM_MODEL, messages: [{ role: "system", content: 提示 }, { role: "user", content: 问话 }], max_tokens: 4000 }),
  });
  if (!r.ok) throw new Error(`接口 ${r.status}`);
  return ((await r.json()) as { choices: { message: { content: string } }[] }).choices[0].message.content;
}

async function 跑() {
  const 出 = await Promise.all(题.map(async ([话, 该]) => {
    const 段 = 拼打法(打法们, 话);
    const 名单 = [...段.matchAll(/> \d+\.【.+?】(.+)/g)].map((m) => m[1]);
    const 原 = await 问(话);
    const { 尾 } = 出处滤(名单, () => {}).收尾(原);
    const 用 = [...尾.matchAll(/《([^》]+)》/g)].map((m) => m[1]);
    const 对 = 该.length ? 用.includes(该[0]) && 用.every((x) => 该.includes(x)) : 用.length === 0;
    return `${对 ? "对" : "错"}${是问怎么回(话) ? "" : "（没被认成问怎么回）"}｜${话}｜用了：${用.join("、") || "无"}｜原回答末尾：${JSON.stringify((process.env.EVAL_FULL ? 原 : 原.slice(-80)))}`;
  }));
  console.log(出.join("\n"));
  console.log(`对 ${出.filter((x) => x.startsWith("对")).length}/${题.length}；没认出来的 ${出.filter((x) => x.includes("没被认成")).length}`);
}
void 跑();
