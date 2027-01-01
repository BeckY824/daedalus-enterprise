/**
 * 企业版数据接入（2026-10-24）：把原系统（飞书 / 钉钉 / 它们导出的 Excel）的数据搬进来。
 *
 * 一条路走到底，不分来源：
 *   适配器拉原始记录 → 猜映射（规则 + AI）→ 清洗 → 试跑报告 → 人确认 → 正式写入
 *   → 之后增量同步走同一套映射和清洗 → 切换日关掉同步、留快照。
 * Excel 是兜底，也是第一版先走通的那条；飞书 / 钉钉接口做成适配器，拿到权限再接。
 *
 * 这一层只放类型和字段表，不碰库。
 */

export type 来源 = "excel" | "feishu" | "dingtalk";
export const 来源们: 来源[] = ["excel", "feishu", "dingtalk"];
export const 来源名: Record<来源, string> = { excel: "Excel 导出", feishu: "飞书", dingtalk: "钉钉" };

export type 实体 = "customer" | "contact" | "lead" | "opportunity" | "followup";
/** 写入顺序：父先子后（联系人、商机、跟进要挂在客户下面，跟进还可能挂商机）。撤回反过来 */
export const 实体顺序: 实体[] = ["customer", "lead", "contact", "opportunity", "followup"];
export const 实体名: Record<实体, string> = {
  customer: "客户",
  contact: "联系人",
  lead: "线索",
  opportunity: "商机",
  followup: "跟进记录",
};

/** 原系统给的一条。字段名是原系统的列名 / 接口字段名，值一律当字符串 */
export type 原始记录 = {
  实体: 实体;
  /** 原系统里的 ID；Excel 没有 ID 列时由 excel.ts 按关键字段算一个稳定的 */
  外部ID: string;
  字段: Record<string, string>;
  /** Excel 里的行号（从 1 数），报问题时说得出是哪一行 */
  行号?: number;
  /** 哪个文件 / 哪张表来的，报问题用 */
  出处?: string;
};

/**
 * 原系统的通讯录（组织架构同步用，src/lib/enterprise-import/org-sync.ts）：部门和人，ID 都是原系统的。
 * 部门的上级外部ID 为 null = 挂在根上（飞书的「0」、钉钉的「1」本身不算一个部门）。
 */
export type 通讯录部门 = { 外部ID: string; 名: string; 上级外部ID: string | null; 排序: number };
export type 通讯录人 = {
  外部ID: string;
  名: string;
  邮箱?: string;
  职务?: string;
  /** 第一个当主部门；空 = 挂在根上 */
  部门外部IDs: string[];
  /** 直属上级（原系统里设了的才有） */
  上级外部ID?: string;
  /** 是哪个部门的负责人 */
  是负责人?: boolean;
  离职?: boolean;
};
export type 通讯录 = { 部门们: 通讯录部门[]; 人们: 通讯录人[] };

/**
 * 我们这边的标准字段。`ref` 结尾的是「挂到谁下面」：
 * customerRef / customerName 认客户，opportunityRef / opportunityName 认商机（跟进用）
 */
export const 标准字段 = {
  customer: ["id", "name", "phone", "owner", "followStatus", "custStatus", "customerType", "remark", "email", "wechat", "whatsapp", "country", "source", "level", "website", "shortName", "addrCountry", "addrProvince", "addrCity", "addrDistrict", "assignWay", "landline", "archiveTier"],
  contact: ["id", "customerRef", "customerName", "name", "position", "phone", "email", "wechat", "isPrimary", "remark", "gender", "birthday", "hobby", "address"],
  lead: ["id", "name", "contact", "phone", "email", "industry", "source", "status", "owner", "remark"],
  opportunity: ["id", "customerRef", "customerName", "name", "amount", "stage", "status", "probability", "expectedDealAt", "closedAt", "owner", "remark", "dealDemand", "contractAmount", "contractCurrency", "depositAmount", "depositCurrency"],
  followup: ["id", "customerRef", "customerName", "opportunityRef", "opportunityName", "type", "title", "content", "occurredAt", "owner", "status"],
} as const satisfies Record<实体, readonly string[]>;

export const 字段中文: Record<string, string> = {
  id: "原系统 ID",
  name: "名称",
  phone: "电话",
  owner: "负责人",
  creator: "创建人",
  followStatus: "跟进状态",
  custStatus: "客户状态",
  customerType: "客户类型",
  remark: "备注",
  email: "邮箱",
  wechat: "微信",
  whatsapp: "WhatsApp",
  country: "国家 / 地区",
  source: "来源",
  level: "客户等级",
  website: "网站",
  // 企业版主表新几格（迁移 072）：简称、地址四格、分配方式；联系人性别 / 生日 / 爱好 / 地址
  shortName: "客户简称",
  addrCountry: "地址国家",
  addrProvince: "省份",
  addrCity: "城市",
  addrDistrict: "区县",
  assignWay: "分配方式",
  // 客户的座机（M-导入-24）：不单独落库——电话那格空着就当电话，否则进备注「座机：…」；导入时也拿它查重（M-导入-24 / 29）
  landline: "座机",
  // 客户归档档位（迁移 114，M-导入-23）：A1 / A2 / B / C / D / E
  archiveTier: "归档档位",
  gender: "性别",
  birthday: "生日",
  hobby: "爱好",
  address: "联系人地址",
  customerRef: "所属客户 ID",
  customerName: "所属客户名称",
  position: "职位 / 关系",
  isPrimary: "关键联系人",
  contact: "联系人",
  industry: "行业",
  status: "状态",
  amount: "金额",
  stage: "阶段",
  probability: "赢率",
  expectedDealAt: "预计成交日期",
  closedAt: "成交 / 输单日期",
  opportunityRef: "所属商机 ID",
  opportunityName: "所属商机名称",
  type: "跟进方式",
  title: "标题",
  content: "内容",
  occurredAt: "跟进时间",
  // 项目的需求描述（原成交需求）/ 合同金额 / 定金金额（迁移 097，只在项目模式落库）
  dealDemand: "需求描述",
  contractAmount: "合同金额",
  contractCurrency: "合同币种",
  depositAmount: "定金金额",
  depositCurrency: "定金币种",
};

/**
 * 每类必填的标准字段：缺了这一格整条跳过（跟进的标题 / 内容缺一个能拿另一个补，不在这里）。
 * 客户的名称（全称）不必填（P-抬头-16，取代 M-导入-54 补名的做法）：留空照导，报告里记一条「没有全称」，
 * 不补「联系人名｜国家」这类名字；这家的联系人、商机 / 项目、跟进只能按所属客户 ID 挂
 */
export const 必填: Record<实体, string[]> = {
  customer: [],
  contact: ["name"],
  lead: ["name"],
  opportunity: ["name"],
  followup: [],
};

/** 列映射：原列名 → 标准字段（"" = 不用这一列） */
export type 列映射 = Record<string, string>;

/**
 * 一整套映射。试跑时猜出来，人可以改，正式导入和之后的同步都照这一份走（存在批次 / 设置里）
 */
export type 映射 = {
  列: Partial<Record<实体, 列映射>>;
  /** 原系统的负责人写法（名字或邮箱）→ 我们的成员 id；"" = 用默认负责人 */
  负责人: Record<string, string>;
  /** 原系统的值 → 我们的值。阶段：原阶段 → 我们五个阶段之一，或 "输单" */
  值: {
    阶段: Record<string, string>;
    线索状态: Record<string, string>;
    跟进类型: Record<string, string>;
    跟进状态: Record<string, string>;
  };
  /** 对不上的负责人落到谁名下 */
  默认负责人Id: string;
  /** 企业版只用项目：商机行写成项目，「阶段」对照的是项目节点 / 结局（见 project-target.ts） */
  项目?: boolean;
  /**
   * 企业版这批新建的客户、项目落哪条业务线（11-02 定：导入时人手动选内贸 / 外贸 / 暂不分配，不按地址猜）。
   * 正式导入前必选；更新已有的不动它们的业务线。之后的同步照这一份走，老映射没选过的新建一律暂不分配（不进自动分配）
   */
  业务线?: "内贸" | "外贸" | "暂不分配";
  /**
   * 规则认不出的格子 → 我们的写法（AI 清洗补认的，或人在报告里改的）。null = 认不出，照规则原样进备注。
   * 金额写数字串、日期写 YYYY-MM-DD、时间写 YYYY-MM-DD HH:mm、国家 / 来源写候选里的叫法；清洗时照规则再认一遍，认不出不用
   */
  格式?: Partial<Record<格式类, Record<string, string | null>>>;
  /** 本批里名字很像、电话不同的两家客户是不是同一家：键 `前一家名键|后一家名键`。true = 后一家并进前一家 */
  同一家?: Record<string, boolean>;
  /** 每个字段 / 每个值是谁定的：规则 / AI / 手动。只给报告看 */
  说明?: Record<string, "规则" | "AI" | "手动">;
};

/** AI 清洗补认的几类格子（ai-clean.ts） */
export const 格式类们 = ["金额", "日期", "时间", "国家", "来源"] as const;
export type 格式类 = (typeof 格式类们)[number];

export type 值对照名 = keyof 映射["值"];

/** 清洗时发现的问题。跳过 = 这一条不写；提醒 = 照写，但要人看一眼 */
export type 问题 = {
  级别: "跳过" | "提醒";
  类别: "缺必填" | "重名" | "疑似重名" | "负责人对不上" | "负责人空着" | "负责人有几个" | "阶段对不上" | "值对不上" | "找不到客户" | "客户不唯一" | "找不到商机" | "格式不对" | "缺日期" | "ID 重复" | "号码重复" | "同名不同号放行" | "负责人暂停接收" | "没有全称" | "按名称挂不上" | "名称待核" | "外贸缺手机号";
  实体: 实体;
  外部ID: string;
  行号?: number;
  出处?: string;
  说明: string;
  /** 号码重复：撞到的我们这边已有的联系人，报告里摆成能点进去的客户页链接（导入只给老板 / 总管理员，都看得到） */
  链接?: { 名: string; 客户Id: string }[];
  /** 清洗时记下的名字和号码，给 hit-report 认撞的是哪位；认完就删，不存进报告 */
  撞?: { 名: string; 号们: (string | null | undefined)[]; 来源?: unknown; 备注?: unknown };
};

/** 清洗后、待写的一条。值里的键是落库的列名（customer 的外贸几格也在里面，写的时候分开） */
export type 待写 = {
  实体: 实体;
  外部ID: string;
  值: Record<string, string | number | boolean | null>;
  /** 挂到哪个客户：本批里的外部 ID，或我们这边已有的客户 id */
  父客户?: { 外部ID: string } | { 本地ID: string };
  父商机?: { 外部ID: string } | { 本地ID: string };
  /**
   * 同一批里认出是同一家（同号、外部 ID 不同）：并到这个外部 ID 那条上，自己不另建。
   * 写入时只记一条对照（这个外部 ID 也指向同一条记录），子记录挂它也能挂上
   */
  并入?: string;
  /** 原表创建人对上的账号（P-挂靠-03，客户行 / 联系人行）：新建的联系人记他做贡献人；没有 / 对不上记导入账号 */
  创建人?: string;
  /**
   * 落到我们这边哪条已有记录上：对照 = 以前导过、对照表里有（之后走三方合并）；
   * 同号 = 老批次（M-导入-29 之前试跑的）记的「我们这边早就有这个号的客户」：现在写入时一律不导（归档 / 普通导入撞号都跳过）。没有 = 新建
   */
  目标?: { 本地ID: string; 方式: "对照" | "同号" };
  /** 导过、这次指纹和上次一样：写的时候直接跳过，报告里算「没变」不算「更新」 */
  没变?: true;
  /** 企业版：WhatsApp 列认出来、和电话那格不同的号，写的时候也落成联系人的手机号（T-0982） */
  另号?: string[];
  /** 新建的客户 / 线索没有手机座机，WhatsApp 那格只有用户名、或写了号却认不出：这批选外贸就不写（T-0982） */
  外贸缺号?: "用户名" | "认不出";
  /** 这几格原表给的是打了码的样子：已导过的不碰，不算原系统清空（T-1509） */
  打码格?: string[];
  /** 清洗后整条的指纹：同步时没变就跳过 */
  指纹: string;
  /** 原系统给的原始字段（留档） */
  原始: Record<string, string>;
  行号?: number;
  出处?: string;
};
