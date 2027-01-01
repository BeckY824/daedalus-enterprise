/**
 * T-0693 录音整理真接口冒烟（12-21）：编造一段约 7 分钟、两人对话的转写，用 c2 同一个模型和提示词真调一遍 AI整理，
 * 只打印模型名、字符数、finish_reason、输入 / 输出 / 思维链 token、整理结果有没有主题和要点；不打印正文、不打印密钥。
 * 用法（凭据在 ~/CRM/ent-demo-data/.llm-env，不打印；真接口要走本机代理）：
 *   set -a; source ~/CRM/ent-demo-data/.llm-env; set +a; NODE_USE_ENV_PROXY=1 npx tsx scripts/ent-rec-summary-smoke.ts [次数=3]
 * 只在本机跑，不连 c2、不写库（直接 fetch 一次原始请求看 token，再走 AI整理 的真路径）。
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { 整理提示词 } from "@/lib/enterprise/recording/rec-summary";

const 编造句 = [
  "这个项目你们上周去见了对方的采购负责人，我想先听听你自己怎么复盘的。",
  "我觉得整体还可以，对方对我们的方案没有明显反对，就是预算那块他说要回去再和财务确认。",
  "好，预算这块你有没有给他一个明确的时间点？比如下周三之前给我们回复。",
  "这个我没有明确提，就说了尽快，他也说好的好的。",
  "那这里就是一个可以改进的地方，下次见面或者电话里要把时间说死，不然很容易拖。",
  "明白，我今天下午就给他发一条消息，把下周三作为确认的日期写进去。",
  "另外方案演示的时候你讲了二十多分钟的功能，对方的技术同事中间看手机了，你有没有注意到。",
  "有注意到，但是我当时想把功能讲完整，所以没有停下来问他们关心什么。",
  "这个是很典型的问题，先问清楚对方最关心的三件事，再按这三件事来展开，会比逐条讲功能有效很多。",
  "好的，我回去把演示的顺序重新排一下，先放他们提过的两个场景。",
  "还有一点，上次你答应他们要补一份同行案例，现在做到哪一步了？",
  "案例材料我已经整理了一半，还差一个客户的授权，我这周内争取拿到。",
  "授权拿不到的话就换一个能公开的案例，不要卡在一个上面，周五之前要把材料发出去。",
  "可以，我周四之前如果还没拿到授权就直接换案例，周五上午发给他。",
  "最后我想说，你这次的沟通态度是对的，没有硬推，也没有急着报价，这个节奏我是认可的。",
  "谢谢，那接下来我先把时间点和案例这两件事落实，再约一次线上沟通。",
];
function 编造转写(字数: number): string {
  const 行: string[] = [];
  let t = 0;
  let 总 = 0;
  for (let i = 0; 总 < 字数; i++) {
    const 句 = 编造句[i % 编造句.length];
    const 时 = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    const 行文 = `(${时}) 说话人 ${(i % 2) + 1}：${句}`;
    行.push(行文);
    总 += 行文.length;
    t += 11;
  }
  return 行.join("\n");
}

async function 原始一次(提示词: string, 选: { thinking关: boolean; 预算: number }) {
  const u = (process.env.LLM_BASE_URL ?? "").replace(/\/+$/, "");
  const body: Record<string, unknown> = {
    model: process.env.LLM_MODEL,
    messages: [{ role: "system", content: "你是 CRM 系统的录入与分析助手。必须只输出用户要求的 JSON。" }, { role: "user", content: 提示词 }],
    temperature: 0.2,
    max_tokens: 选.预算,
    response_format: { type: "json_object" },
  };
  if (选.thinking关) body.thinking = { type: "disabled" };
  const r = await fetch(`${u}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${process.env.LLM_API_KEY}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
  const j = (await r.json()) as { choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } } };
  return { 状态: r.status, finish: j.choices?.[0]?.finish_reason, 入: j.usage?.prompt_tokens, 出: j.usage?.completion_tokens, 思: j.usage?.completion_tokens_details?.reasoning_tokens ?? 0, 正文字数: (j.choices?.[0]?.message?.content ?? "").length };
}

async function main() {
  if (!process.env.LLM_API_KEY || !process.env.LLM_BASE_URL) throw new Error("没读到 LLM 凭据（先 source ~/CRM/ent-demo-data/.llm-env）");
  const 次 = Number(process.argv[2] ?? 3);
  const 转写 = 编造转写(3500);
  const 提示词 = 整理提示词(转写, true);
  console.log(`模型 ${process.env.LLM_MODEL} · 编造转写 ${转写.length} 字 · 提示词 ${提示词.length} 字`);
  for (const 选 of [{ thinking关: false, 预算: 2000 }, { thinking关: true, 预算: 2000 }, { thinking关: true, 预算: 3000 }]) {
    for (let i = 0; i < 次; i++) {
      const r = await 原始一次(提示词, 选).catch((e) => ({ 状态: -1, finish: String(e?.name ?? e), 入: 0, 出: 0, 思: 0, 正文字数: 0 }));
      console.log(`思考${选.thinking关 ? "关" : "开"} 预算${选.预算} 第${i + 1}次：状态 ${r.状态} finish=${r.finish} 输入 ${r.入} 输出 ${r.出} 其中思维链 ${r.思} 正文 ${r.正文字数} 字`);
    }
  }
  // 真路径：走 AI整理（chatJSON，读 LLM_* 环境）
  const { AI整理 } = await import("@/lib/enterprise/recording/rec-summary");
  for (let i = 0; i < 次; i++) {
    const r = await AI整理(转写, 2, false).then((x) => (x.可总结 ? `可总结 主题${x.主题.length}字 要点${x.要点.length}字` : "不可总结")).catch((e) => `失败：${e instanceof Error ? e.message.slice(0, 40) : e}`);
    console.log(`AI整理 真路径 第${i + 1}次：${r}`);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
