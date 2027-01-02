/**
 * 删客户、删项目按走法开哪只框（T-1025）。走法由服务端算好（delete-requests/setting.ts）：
 * 设定 = null → 开关关着，原来的框一字不改；有 申请 → 「申请删除」框；没有 申请 → 原来的框加必填原因。
 * 提交动作随设定传进来，这里不引服务端文件。
 */
import type { 后果框参数, 后果条 } from "@/components/ConsequenceDialog";
import { 申请删除录音话 } from "@/lib/enterprise/rec-pending-words";
import type { 原因门槛 } from "@/lib/biz-core/reason-text";
import type { 删除种类 } from "@/lib/enterprise/delete-request-core";
import type { 提交结果 } from "@/lib/enterprise/delete-request-core";

export type 删除设定 = { 门槛: 原因门槛; /** 现在交了也收不了（走申请的、直接删的都算）：开框前只说这句 */ 挡?: string; /** 公海冷却天数，null = 永久，不给按默认 */ 冷却天数?: number | null; 申请?: (kind: 删除种类, ids: string[], 原因: string) => Promise<提交结果> };
type 问 = (p: 后果框参数) => Promise<boolean>;

export const 删除原因格 = (设定: 删除设定, kind: 删除种类, ids: string[]): NonNullable<后果框参数["填写"]> =>
  ({ 叫: "删除原因", 来源: "删除", 门槛: 设定.门槛, 草稿键: `删除:${kind}:${ids.length > 1 ? `${ids.length}:` : ""}${ids[0]}` });

/** 「申请删除」框：只写原因、不做选择；交成了另开一只框说下一步、列没提交上的 */
export async function 问申请删除(问后果: 问, p: { 题: string; 设定: 删除设定; kind: 删除种类; ids: string[]; 跳过条?: 后果条[]; /** 其中没发出的录音（T-0889） */ 录音?: number; 交了?: () => void }): Promise<void> {
  const 提交 = p.设定.申请!;
  const { 冷却天数: 天 = 90 } = p.设定;
  let 结果: Extract<提交结果, { ok: true }> | undefined;
  const 成了 = await 问后果({
    题: p.题,
    宽: 480,
    后果: [
      { 标: "先想想", 话: `不想跟了请退回公海，退回后${天 === null ? "" : ` ${天} 天内`}自己领不回来；建错、重复、测试的，或实在要不到联系方式的，才申请删除` },
      { 标: "之后", 话: "系统管理员同意后才删除，处理前照常跟进" },
      ...(p.录音 ? [{ 标: "录音", 级: "警" as const, 话: 申请删除录音话(p.录音) }] : []),
      ...(p.跳过条 ?? []),
    ],
    填写: 删除原因格(p.设定, p.kind, p.ids),
    是: "提交申请",
    危: false,
    做: async (原因) => {
      const r = await 提交(p.kind, p.ids, 原因 ?? "");
      if (!r.ok) return r;
      结果 = r;
      p.交了?.();
    },
  });
  if (!成了 || !结果) return;
  const 重 = 结果.没成的.filter((x) => x.已申请).length;
  void 问后果({
    题: 重 ? `已提交 ${结果.成的.length} 位，${重} 位已经申请过，没重复提交` : `已提交 ${结果.成的.length} 条删除申请`,
    后果: [
      { 标: "之后", 话: "等系统管理员处理，结果会发通知给你" },
      ...结果.没成的.filter((x) => !x.已申请).map((x): 后果条 => ({ 标: "没提交", 级: "警", 话: `${x.名 ? `「${x.名}」` : ""}${x.原因}` })),
    ],
    是: "知道了",
    危: false,
    做: () => undefined,
  });
}

/** 删项目：原框 是开关关着时的那只框（做 收原因） */
export function 问删项目(问后果: 问, 设定: 删除设定 | null | undefined, id: string, 名: string, 原框: 后果框参数, 交了?: () => void, 录音?: number): void {
  if (设定?.挡) void 问后果({ 题: `${设定.申请 ? "申请删除" : "删除"}项目「${名}」`, 后果: [{ 标: "删不了", 级: "危", 话: 设定.挡 }], 是: "知道了", 危: false, 做: () => undefined });
  else if (设定?.申请) void 问申请删除(问后果, { 题: `申请删除项目「${名}」`, 设定, kind: "project", ids: [id], 录音, 交了 });
  else void 问后果(设定 ? { ...原框, 填写: 删除原因格(设定, "project", [id]) } : 原框);
}
