/** AI 卡确认之后传附件（ProposalCard 用）：名片原图、对话截图。没传上的写到卡上（set图错），传完 刷新 */
import { 取走名片原图, 图的分类 } from "@/lib/card-scan/originals";
import { 传附件 } from "@/lib/attachment-upload";
import type { 附件去处 } from "@/app/(app)/dashboard/apply";

/**
 * 逐张传，不并发：几张大图同时压、同时传，慢机器上会卡住界面。
 * 线索已经建好了，图没传上去不回滚，只说清几张没存、到哪补（企业版联系人附件，2026-10-28）
 */
export async function 存名片原图(卡id: string, 去处: 附件去处, set图错: (话: string) => void, 刷新: () => void) {
  const 图们 = 取走名片原图(卡id);
  if (!图们.length) return;
  const 挂在 = "contactId" in 去处 ? { contactId: 去处.contactId } : { leadId: 去处.leadId };
  const 错: string[] = [];
  for (const f of 图们) {
    // 分类只有联系人附件认（线索上的附件不分格）
    const r = await 传附件(挂在, f, "contactId" in 去处 ? 图的分类(f) : null);
    if (!r.ok) 错.push(r.error);
  }
  const 到哪补 = "contactId" in 去处 ? "到客户的联系人上点「附件」补传" : "到线索页编辑这条线索补传";
  // 写在回执下面（原型 g.notice：不弹顶部提示），人看得见、也知道到哪补
  if (错.length === 图们.length) set图错(`名片照片没存上：${错[0]}。${到哪补}`);
  else if (错.length) set图错(`${图们.length} 张名片照片存了 ${图们.length - 错.length} 张，${错.length} 张没存上（${错[0]}）。${到哪补}`);
  刷新();
}

/**
 * 对话里带的截图存成新线索首条沟通的附件（11-18）：凭建线索那一下签给我的首条附件票传（建好多半已分给别人，我不是负责人，
 * 不凭票传不上——一般规矩不放宽）。逐张传，线索已经建好了，没传上的不回滚，写在回执下面、说清找谁补
 */
export async function 存对话截图(图们: File[], 票: { followUpId: string; 票: string } | undefined, set图错: (话: string) => void, 刷新: () => void) {
  const 到哪补 = "可请项目负责人在这条线索的首条沟通上补传";
  if (!票) {
    set图错(`截图没存上：没拿到上传凭证。${到哪补}`);
    return;
  }
  const 错: string[] = [];
  for (const f of 图们) {
    const r = await 传附件({ followUpId: 票.followUpId }, f, null, 票.票);
    if (!r.ok) 错.push(r.error);
  }
  const 存了 = 图们.length - 错.length;
  if (!存了) set图错(`截图没存上：${错[0]}。${到哪补}`);
  else if (错.length) set图错(`${图们.length} 张截图存了 ${存了} 张，${错.length} 张没存上（${错[0]}）。${到哪补}`);
  刷新();
}

export type 原图没传上 = { 话: string; 重试?: () => void };

/**
 * 记到已有客户（T-1399）：这条路不建联系人，名片原图凭首条附件票挂到这次记下的沟通上。沟通已经记好，传不上不回滚；
 * 没传上的几张留在闭包里，卡上点「重试」只补这几张。没拿到票就只说一句、不给重试
 */
export async function 存名片原图到沟通(卡id: string, 票: { followUpId: string; 票: string } | undefined, 报: (没传上: 原图没传上 | null) => void, 刷新: () => void) {
  const 话 = "名片原图没传上，请到客户页补传";
  const 图们 = 取走名片原图(卡id);
  if (!图们.length) return;
  if (!票) return 报({ 话 });
  const 传 = async (待传: File[]) => {
    报(null); // 重试一点下去提示先收掉，按钮没了就点不出第二遍
    const 剩: File[] = [];
    let 因 = "";
    for (const f of 待传) {
      const r = await 传附件({ followUpId: 票.followUpId }, f, null, 票.票);
      if (!r.ok) { 剩.push(f); 因 = r.error; }
    }
    if (剩.length) 报({ 话: `${话}（${因}）`, 重试: () => void 传(剩) });
    刷新();
  };
  await 传(图们);
}
