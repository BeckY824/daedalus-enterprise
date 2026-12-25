/** 拼给模型看的固定话：提议工具的取值表、客户画像里的外贸档案段（从 tools.ts 挪出，给文件行数让路） */
import type { BusinessConfig } from "../business-config";
import { statusLabel } from "../business-config";
import { FOLLOW_TYPES, FOLLOW_METHODS, FOLLOW_STATUSES, DECISION_STATUSES, LEAD_STATUSES } from "../constants";
import { 可改字段表, 档案能改的字段 } from "./proposals";

/**
 * 提议工具的取值表，拼进系统提示词，省得模型猜。
 *
 * **状态那两行写成「显示名（值：存储值）」**：模型必须输出存储值（库里按值存、代码按值判），
 * 但它读到的上下文里全是显示名——通用版里人看到的是「已演示」，值却是「已试听」。
 * 只给值，模型会在回答里对着企业客户说「试听」；只给显示名，它写回来的值又落不了库。
 * 两个都给，各归各位。名词和档案字段也一律跟着业务配置走，别写死「学员」。
 */
export function proposalVocab(b: BusinessConfig): string {
  const 字段表 = 可改字段表(b);
  const 带值 = (v: string) => {
    const l = statusLabel(b, v);
    return l === v ? v : `${l}（值：${v}）`;
  };
  return `线索状态：${LEAD_STATUSES.join(" / ")}
跟进状态：${FOLLOW_STATUSES.map(带值).join(" / ")}
决策状态：${DECISION_STATUSES.map(带值).join(" / ")}
跟进类型：${FOLLOW_TYPES.map((t) => t.label).join(" / ")}
计划方式：${FOLLOW_METHODS.join(" / ")}
档案里能改的字段：${档案能改的字段().map((f) => `${f}（${字段表[f].label}）`).join("、")}
渠道负责人有两种改法，别混：
  改**某一位**${b.customer ?? "客户"}的渠道负责人（登记错误、单个订正）→ propose_customer_update 的 channelOwnerName，只动这一位
  改**渠道本身**的负责人（换人接手）→ propose_channel_update，只影响之后新增的${b.customer ?? "客户"}，已有的不动；直接提，不用先 list_channels 查名字
channelName 收的是渠道名、referrerName 收的是${b.customer ?? "客户"}名，绝不要把销售的名字塞进去。
${字段表.grade.label}：${(字段表.grade.values ?? []).join(" / ")}`;
}

/** 客户画像里外贸档案那一段（2026-10-05）：有什么说什么，一格都没填就不说 */
export function 外贸说法(x: { country: string | null; whatsapp: string | null; wechat: string | null; email: string | null; source: string | null; level?: string | null; website?: string | null } | null): string {
  if (!x) return "";
  const 段 = [
    x.level && `客户等级 ${x.level}`,
    x.country && `国家 ${x.country}`,
    x.whatsapp && `WhatsApp ${x.whatsapp}`,
    x.wechat && `微信 ${x.wechat}`,
    x.email && `邮箱 ${x.email}`,
    x.source && `来源 ${x.source}`,
    x.website && `官网 ${x.website}`,
  ].filter(Boolean);
  return 段.length ? `${段.join("；")}；` : "";
}
