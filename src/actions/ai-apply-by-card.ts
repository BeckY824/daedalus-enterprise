/** 带卡号的确认按库里的记号认（从 apply.ts 搬出；不带 "use server"，只给 applyProposal 调） */
import type { requireUser } from "@/lib/auth";
import type { Proposal } from "@/lib/agent/proposals";
import { 卡写记号, 卡摘要, 读卡记号, 补卡撤销, 排队办, 认卡号 } from "@/lib/biz-core/ai-card-once";
import { 记确认 } from "@/lib/biz-core/ai-card-trace";
import { 认段料, 重记话 } from "@/lib/enterprise/chat-segment";
import { 已记下, 没写成 } from "@/lib/flows/ai-card-seen";
import { 服务端零散口 } from "@/packs/misc-server-steps";
import type { ApplyResult, 确认选项 } from "@/actions/ai-apply";

type 我 = Awaited<ReturnType<typeof requireUser>>;

export async function 按卡号认(input: Proposal, me: 我, 选项: 确认选项 | undefined, 确认一次: (input: Proposal, me: 我, 选项?: 确认选项) => Promise<ApplyResult>): Promise<ApplyResult> {
  // T-1361 / T-1451：带卡号的记沟通两种、记回款、建客户、计划（改期）、改客户、改状态卡按库里的记号认（不看 10 分钟、不看内容）；飞书消息写入有自己的编号，不叠
  const 号 = 认卡号(选项?.卡号);
  if (号 && (input?.kind === "add_followup" || input?.kind === "project_followup" || input?.kind === "payment_add" || input?.kind === "add_lead" || input?.kind === "add_plan" || input?.kind === "update_customer" || input?.kind === "set_status") && !服务端零散口.从飞书写入中()) {
    const key = `${号}:1`, 摘要 = 卡摘要(input);
    return 排队办(`${me.id}:${key}`, async () => {
      const 认 = async () => { const 上 = await 读卡记号(me.id, key); return 上 ? 已记下(me, input, key, 上, 摘要) : null; };
      const 先 = await 认();
      if (先) return 先;
      const 沟通 = input.kind === "add_followup" || input.kind === "project_followup";
      const 料 = 认段料(选项);
      const 写 = async (): Promise<ApplyResult> => {
        const 记过 = 沟通 && !选项?.再记 ? await 重记话(me.id, 料) : undefined;
        if (记过) return { ok: false, error: 记过, 记过: true };
        let r: ApplyResult;
        try {
          r = await 卡写记号.run({ 用户id: me.id, key, 摘要, ...料, 交: input, 附: 选项 }, async () => await 确认一次(input, me, 选项));
        } catch (e) {
          const 上 = await 认();
          if (上) return 上;
          return 没写成(e);
        }
        if (!r.ok) return (await 认()) ?? r;
        await 记确认(null, me.id, 号, input, 选项); // 事务里记过的这里跳过；没走记号的写法在这里补上
        if (r.撤销) await 补卡撤销(me.id, key, r.撤销);
        return r;
      };
      // 两张记沟通卡同时确认：判重和写入按人排队
      return 沟通 ? 排队办(`${me.id}:沟通判重`, 写) : 写();
    });
  }
  // 合同、卡点、联系人等没有单一事务：写成之后补记（记不上不影响已写成的）
  const r = await 确认一次(input, me, 选项);
  if (号 && r.ok) await 记确认(null, me.id, 号, input, 选项);
  return r;
}
