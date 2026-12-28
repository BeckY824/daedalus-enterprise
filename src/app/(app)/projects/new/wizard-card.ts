/**
 * 向导里「拍名片」的原图（T-1457）：只留在内存，建成客户后挂到建成的联系人上。
 * 向导关掉、清空就丢掉；丢掉之后才认完的那张也不收，免得挂到下一位客户身上。
 */
import { 取走名片原图, 有名片原图, 标名片图, 记下名片原图 } from "@/lib/card-scan/originals";
import { 存名片原图 } from "@/components/proposal-attach-upload";
import { 有认到, type 认出 } from "@/lib/enterprise/wizard-prefill";

const 键 = "wizard-card";
let 代 = 0;

/** 内存里还留着原图没有 */
export const 名片图还在 = () => 有名片原图(键);
export const 清名片待传 = () => { 代++; 取走名片原图(键); };
/** 清空一次加一：拿来判这张认的是不是清空前拍的、组件要不要重新挂 */
export const 名片代 = () => 代;
/** 换成另一个人时丢掉上一张原图（表单没清，代不动） */
export const 丢名片图 = () => { 取走名片原图(键); };

/** 开拍时调；认完把图交给返回的函数。什么都没认出的图不收 */
export function 名片待传() {
  const 这代 = 代;
  /** 收下了回 true */
  return (f: File, 认: 认出): boolean => {
    if (这代 !== 代 || !有认到(认)) return false;
    标名片图(f);
    记下名片原图(键, [f]);
    return true;
  };
}

/** 建好之后调：传上了或本来没拍名片回 null，没存上回一句要给人看的话；不抛错，不拦建客户 */
export async function 传名片原图(r: object): Promise<string | null> {
  if (!有名片原图(键)) return null;
  const 联系人 = "contactId" in r ? (r as { contactId?: string | null }).contactId : null;
  if (!联系人) {
    取走名片原图(键);
    return "名片照片没存上：这次没建联系人。到客户页加上联系人后，在联系人上点「附件」补传";
  }
  let 话: string | null = null;
  try {
    await 存名片原图(键, { contactId: 联系人 }, (s) => { 话 = s; }, () => {});
  } catch {
    话 = "名片照片没存上。到客户的联系人上点「附件」补传";
  }
  // 客户已经分走的，录入人进不去那位联系人，让他找负责人
  return 话 && "转走" in r && r.转走 ? (话 as string).replace(/到客户的联系人上点「附件」补传$/, "请让负责人在联系人上补传") : 话;
}
