/** 首页 AI 项目类建议卡的卡形状（纯类型和它用到的常量）；校验在 lib/agent/project-proposals.ts */
import type { 位置 } from "@/lib/project-core/nodes";
import type { 原因门槛 } from "./reason-text";
import type { 项目画像键 } from "./dict-kinds";

/** 按名字找到不止一个：人在卡上挑。补 = 挑了之后合进卡里的几格（那个项目算好的 到 / 步、客户…） */
export type 候选 = { id: string; 名: string; 说明?: string; 补?: Record<string, unknown> };

type 项目Base = {
  id: string;
  /** T-1361：服务端出卡时发的随机编号，确认时当「卡号」交回；老卡没有 */
  卡号?: string; /** 记了原样（T-1672），忽略时回报 */ 留样?: true;
  /** T-1431：原话段号和「刚记过」那句，服务端出卡时给 */
  段号?: string; 行纹?: string[]; 段批?: string;
  记过?: string;
  customerId: string;
  customerName: string;
  reason: string;
  现值?: Record<string, string>;
  /** 删客户卡、线索认领卡：还没发出的录音条数（删客户录音数 / 将收起的录音数；-1 = 没数出来） */
  录音?: number;
  /** 删客户卡：确认后只是提删除申请（出卡时按这个人算好；T-1087） */
  走申请?: boolean;
  /** 要动的那一条：项目 / 卡点 / 回款 / 联系人 / 客户的 id；空 = 还没挑（候选里挑） */
  targetId: string;
  targetName: string;
  /** 回款、卡点挂在哪个项目（「查看」打开它） */
  projectId?: string;
  候选?: 候选[];
  /** 手写原因开着（T-1086）时工具出卡带上：判无效 / 丢单的原因按字数卡，不走字典；关着没有这一格 */
  手写门槛?: 原因门槛;
};

/** 线索验证的几步（初判 = 销售初判；其余和 lib/project/lead-verify.ts 待哪步 一样） */
export const 验证步们 = ["初判", "市场复核", "销售终验", "总管理终判", "销售认领"] as const;
export type 验证步 = (typeof 验证步们)[number];

/** 联系人卡能改的几格。电话、邮箱、微信不让 AI 改（号码要查重、字段权限会打码，留给联系人页） */
export const 联系人可改 = {
  name: "姓名", position: "职位", remark: "备注", gender: "性别", birthday: "生日", hobby: "爱好", address: "地址",
} as const;
export type 联系人可改字段 = keyof typeof 联系人可改;

/**
 * 画像建议的一条（project_profile 卡）：值 / 现值都按「串的列表」存（单选最多一个，需求类型可多个）。
 * 覆盖 = 现在已有值、沟通里明确说了相反的，默认不勾；补空的默认勾上。选项 = 出卡时字典里启用的，卡上下拉用，落库时服务端照字典重校
 */
export type 画像条 = { 键: 项目画像键; 名: string; 多选: boolean; 值: string[]; 现值: string[]; 覆盖: boolean; /** 多选在原有列表上新增（值 = 旧列表 + 新增）：不算「和现在不一样」，不显示警示 */ 追加?: boolean; 勾: boolean; 来源: string; 选项: string[] };

export type 判无效预告值 = "当场结束" | "送市场复核" | "送管理员最终确认" | "已在等复核" | "照旧";

export type 项目卡 =
  | (项目Base & {
      kind: "project_node";
      /** 人话里的目标：节点名 / 出口叫法 / 结局 / 「下一步」/「终止」 */
      目标: string;
      /** 线索流失、丢单的原因；异常状态的备注 */
      原因: string;
      异常类别: string;
      异常类别们?: string[];
      /** 工具按项目现在的位置算好的落点；落库时按库里的位置重算一遍，对不上就不写 */
      到?: 位置 | null;
      /** 出卡时项目在哪个阶段（只给卡上那句「进了 X 就退不回 Y」用，落库不看） */
      从阶段?: string;
      /** 出卡时项目在哪个节点（只给卡上预告用：潜客培育 / 线索验证里改线索流失 = 判无效，落库不看） */
      从节点?: string;
      /** 服务端出卡时按 可判无效 / 创建人是销售 / 无效交给 算好的预告（lead-verify-terminate.ts 算判无效预告）：卡上只照写，不在前端另判；落库不看 */
      判无效预告?: 判无效预告值;
      /** 出卡时服务端算好的：这一步是推进到订单、项目上还没有签约日期，卡上要出「签约日期」一格（落库那一步按库里此刻的样子再核，不信前端） */
      要签约日期?: boolean;
      /** 出卡时服务端算好的：取消过的单这么一改，约定的取消金额会清掉（卡上写一句，落库不看） */
      清取消金额?: boolean;
      /** 出卡时服务端算好的：选到这几个异常类别时卡上写「留下多少由财务确认」（这单不用确认就是空的） */
      留下待核类别?: string[];
      /** 同上：选到这几类时写「还有 N 批没发出」（没有没发出的就是空的） */
      叫停类别?: string[]; 叫停批数?: number;
      /** 签约日期（YYYY-MM-DD，北京日）：聊天里明说了就预填，人能改；不能是未来 */
      签约日期?: string;
    })
  | (项目Base & {
      kind: "project_followup";
      type: string;
      /** 项目没有主联系人、客户有几位时，卡上点的那一位（T-0727） */
      contactId?: string;
      content: string;
      下一步: string;
      下一步时间: string;
      要卡点: boolean;
      卡点类型: string;
      影响等级: string;
      /** 阻碍原因（11-19 起选了卡点类型就必填；字典里没有的发出去进「待审核」）。标题、卡点描述不再要 */
      阻碍原因: string[];
      /** 卡上阻碍原因下拉的选项：设置里启用的原因（工具出卡时带上），也能现打 */
      原因可选们?: string[];
      /** 11-19 前出的旧卡才有：确认时接在沟通内容后面（并进沟通内容），不悄悄丢 */
      卡点描述?: string;
      /** 开了超时回收、项目在线索 / 商机：下一步时间必填 */
      要时间?: boolean;
      /** 确认人是项目组员、不是能管项目的人（11-19 客户答复）：卡上不摆下一步、不要求，落库也不写项目的下一步 */
      组员记?: boolean;
      /** 售后回访（11-25，E-283）：候选是交付结清的项目——卡上锁着「售后回访」标、不摆下一步，确认时 记项目沟通Action 带 售后回访: true */
      售后回访?: boolean;
      /** 出卡时项目的下一步（T-1472，只有指纹）：确认时和库里的比，同事改过的那件另记成跟进计划 */
      下一步版?: string;
    })
  /** 最后一个 = false：确认人不是最后一个完成的（还有别人没点完成），方案 / 结果不必填，result 记成自己的处理说明。
      缺省 = 按「最后一个」算（必填），落库时 完成卡点 再按当时的人数兜一次 */
  | (项目Base & { kind: "blocker_resolve"; solution: string; result: string; 最后一个?: boolean })
  | (项目Base & { kind: "payment_add"; paidAt: string; currency: string; amount: number })
  | (项目Base & { kind: "payment_delete" })
  | (项目Base & { kind: "lead_verify"; 步: 验证步 | ""; 判: string; 说明: string; 无效原因: string; 无效原因们?: string[]; 隐藏培育?: boolean; 下一步时间: string; 计划内容: string; /** 认领这步选退回公海、手写原因开着时卡上写（T-1086） */ 退回原因?: string })
  | (项目Base & { kind: "contact_update"; 改: { field: 联系人可改字段; value: string }[] })
  | (项目Base & { kind: "customer_delete"; /** 人说的删除原因原话（T-1025，开关 delete-request 开着才有）；和 reason（AI 写的理由）分开 */ 原因?: string })
  | (项目Base & { kind: "project_profile"; /** 这条建议是从哪条沟通来的（忽略记在这条上，同一条不再提醒） */ followUpId: string; 条们: 画像条[] });
