/** 建档向导那份草稿的形状（ProjectWizard.tsx 照旧转出「稿」） */
import type { 联系人三格 } from "@/lib/biz-core/contact-format";
import type { 线 } from "@/lib/biz-core/lead-assign";
import type { 判定稿 } from "@/lib/enterprise/market-judge-ui";
import type { 客户地址 } from "@/lib/biz-core/customer-v2";

export type 向导客户地址 = Pick<客户地址, "addrCountry" | "addrProvince" | "addrCity">;
/** 认出老客户时替人带上的几格：[带之前, 带上的]。换号码时没被人改过的还原 */
export type 老带值 = { 业务线?: [string | null | undefined, string]; 分配方式?: [number | undefined, number]; ownerId?: [string, string] };

/** 向导第一行下面多加的一行号码：kind = ContactMethod.kind（customer-v2.ts 内置号码种类） */
export type 多的号 = { kind?: string; value: string };
export type 名片记 = { 人: string; 公司?: string; 联系人?: string; 主号?: { 值: string; 类型?: string; 原类型?: string }; 号们: 多的号[] };
export type 稿 = {
  /** 第一步那个号码。企业版下是选的那种号码（手机号 / 邮箱 / 微信 / 阿里国际站ID，类型值还是「旺旺ID」），不一定是电话 */
  phone: string;
  /** 企业版第一步选的号码类型（lib/enterprise/contact-format.ts）；开关关着没有这格 */
  号码类型?: string;
  /**
   * 企业版：第一行下面多加的号码（员工反馈「客户会留多个电话或者微信号」），类型 + 号码，连第一行最多 每人最多号码 行。
   * 类型和 AI 新线索卡、联系人表单同一套（号码类型字典默认八种，kind 存库写法）。第一行是查重用的主号，建好和这几行一样记在主要联系人身上（E-260 客户本身没有号码）；
   * 这几行当 联系人.号码们 交给服务端记在主要联系人身上：手机、邮箱、微信、阿里国际站ID 同第一行全公司查重，其余只验格式。老草稿里没有
   */
  更多号码?: 多的号[];
  联系人: { name: string; position: string; phone: string; email: string; wechat: string };
  /** 企业版：上一次查重带进联系人那几格的值（人没动过的，再查一个号时跟着换）；开关关着没有这格 */
  带过?: Partial<联系人三格>;
  /** 客户负责人：没开项目时才用（P-界面-33 默认自己、可改）；开了项目客户归谁由服务端定（P-转-03） */
  客户负责人?: string;
  /**
   * 没开项目（只建客户）时市场成员选的「项目分配方式」（11-18）：客户自带的潜客培育项目怎么分，0 指定 / 1 自动 / 3 暂不分配；
   * 方向 = 按区域的市场成员选自动分配时人改的内贸 / 外贸（没改 = 不交，服务端按默认算）。和带项目时的 项目.分配方式 分开记；老草稿里没有
   */
  只建分配?: { 方式?: number; 方向?: 线 | null };
  /** 市场判定（E-951）：开关开着的市场成员选了终止才有：去向=终止 + 终止原因（合格 / 不合格由服务端按分配方式推出，Even 12-18）；老草稿里没有 */
  市场判定?: 判定稿;
  /** 渠道 / 触点：企业版新建线索至少选一个（P-渠道-08，老草稿里没有）；介绍人：触点 = 客户介绍时挂的已有客户（P-渠道-09） */
  客户: { name: string; school: string; remark: string; 渠道?: string; 触点?: string; 介绍人?: string;
    /** 客户地址三格（企业版，审核 11-18 P1-2，WizardCustomerAddress.tsx）；老草稿里没有 */
    地址?: Partial<向导客户地址> };
  /** 分配方式：企业版才有（默认五项的序号，0 指定 / 1 自动 / 2 公海捞取 / 3 暂不分配 / 4 个人自持）；老草稿里没有 */
  /** 渠道 = 项目来源（企业版，迁移 077）：没另选（空）= 跟客户的渠道；老草稿里没有 */
  /** 业务线（企业版，11-01 A1）：内贸 / 外贸 / 暂不分配，企业版必填；老草稿里没有 = 没填 */
  /** 所在地（企业版，11-02，选填）：项目自己的四格 + 详细地址；业务线手选 = 人动过业务线下拉，所在地的建议就不再覆盖（只在界面用，不交） */
  项目: {
    name: string; ownerId: string; amount: number | null; currency: string; remark: string; 分配方式?: number; 渠道?: string | null; 业务线?: string | null;
    所在地?: 客户地址 & { location?: string | null }; 业务线手选?: boolean;
    /** 指定回复时间（企业版，11-17，选填）：北京墙钟「YYYY-MM-DD HH:mm」，开始 / 结束填一个也行；老草稿里没有 */
    指定回复开始?: string | null; 指定回复结束?: string | null;
    /** 指定分配时间（企业版，11-17 PR3）：null / 没有 = 现在分配；字符串 = 指定时间（北京墙钟，"" = 还没选时刻）。只在指定分配、自动分配时认 */
    定时分配?: string | null;
    /** 分配方向（企业版，11-18）：市场成员选自动分配时人手动选的内贸 / 外贸；没选 = 按默认（不交，服务端同顺序算）。老草稿里没有 */
    分配方向?: 线 | null;
  };
  /** 下一步时间（YYYY-MM-DD HH:mm，老草稿可能只有日期）：开了超时回收时才有这格、必填；老草稿里没有这格 */
  /** 节点：企业版首条沟通必选（跟进节点 = 项目落在线索阶段哪一步，最多到线索验证）；下一步 = 下一步计划（文字，企业版；开了超时回收时必填，11-05）；团队版没有 */
  跟进: { type: string; method?: string | null; content: string; occurredAt: string; 下一步时间?: string | null; 节点?: string; 下一步?: string | null };
  /** 拍过名片、原图只在内存：刷新后从草稿回来要说一句（T-1457）；草稿不存图 */
  拍过名片?: boolean;
  /** 「粘贴聊天」框里的字（WizardPrefill.tsx） */
  粘贴文?: string;
  /** 名片 / 聊天截图往这张表单里填过什么、认出的是谁；换成另一张时照它撤 */
  名片记?: 名片记;
  /** 粘贴聊天填进来的：换成另一张名片时一起撤；聊天认不出姓名，判是不是另一个人时不看它 */
  粘贴记?: 名片记;
  /** T-1214：发过一次才有；认出老客户时替人带上的值 */
  提交号?: string; 老带?: 老带值;
  /** T-1335「TA 换公司了」带进联系人的姓名职位，和本人点之前填的；离开再回来没有带人状态，打开草稿时先照它还原 */
  换带?: { 带: { name: string; position: string }; 原: { name: string; position: string } };
};
