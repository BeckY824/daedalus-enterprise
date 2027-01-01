/**
 * 企业版节点必填 + 自动推进（2026-10-24，D-37）：老板给节点配「必填哪几样」，填齐了项目自动往前推一步。
 * 这里只管目录和算「还差」（界面也引，不能碰 prisma）；读库、推进在 lib/project/db.ts 的 按必填推进。
 *
 * 规矩：
 *   - 没开、或一个节点都没配：和原来完全一样
 *   - 配了必填的节点：填齐了自动推到下一节点（同一步一步走的规矩），留一行节点变更，理由写明是自动推进；
 *     每次触发（保存一项、客户资料连带、记回款…）最多推一格（客户 11-19 定稿）：推到的下一个节点就算也齐了，也停在那，等下一次保存或人点「完成节点」
 *   - 没填齐也能保存，只是不推；节点页上列「还差哪几样」
 *   - 配了必填的节点，缺着必填谁都不能往前推（客户 11-19 定稿「必须全员统一规则必须填齐」：总管理、销售管理也不再能留空先推）；往后退照旧
 *   - 退回到的节点不自动推（退回来一般是要重做，等上级手动推）；退回时已填的都留着
 *   - 没配必填的节点照原来：能管项目的人手动推，不自动推
 * 必填目录只用系统里已有的字段；报价这些还没有的字段，等清单定了再加（合同附件、回款 10-31 加了；痛点标注、项目方案、合同已生效 10-31 迁移 101 加了；
 * 11-01 按客户「项目阶段字段配置矩阵」把系统里已有的列都补进来；矩阵里的「验收材料」11-08 定为「验收报告」附件，M-必填-11；
 * 11-19 客户加了备货状态、物流状态、物流单号三列，迁移 154）
 */
import { 团队版字典, 企业版字典, 企业版旧名换新名, 同名们, type 阶段字典 } from "@/lib/project-core/stage-dict";
import type { 组织规则 } from "./org-rules";
import { 生效的合同状态, 是备货状态, 已备货的备货状态, 默认已签收 } from "./proj-fields";
import { 财务必填项们, 财务加的齐了, 财务免了, 加固定必填, 有固定必填, type 财务必填数据 } from "./finance-board/required-slots";
import { 项目算哪个渠道 } from "../enterprise/channel-name";

/**
 * 项目来源算不算有值——节点必填（齐了）、项目页那一格（load.ts）同一个判断（11-20：原来页面跟客户来源显示有值、必填只认项目自己选的，两边打架）。
 * 和渠道统计同一条规则（项目算哪个渠道）：项目自己选了渠道就是它；没选（向导没另选、系统补建、线索转来、导入）跟客户来源走；两个都空才算没填
 */
export function 项目来源有值(项目来源: string | null | undefined, 客户来源: string | null | undefined): boolean {
  return !!项目算哪个渠道(项目来源, 客户来源);
}

export const 必填项们 = [
  { key: "联系方式", 说明: "电话、座机、WhatsApp、微信、邮箱、阿里国际站 ID 等任一（客户或联系人上的都算）" },
  { key: "来源", 说明: "客户来源或渠道触点（P-渠道-08：公司资源 / 客户介绍的客户主渠道留空、由触点承载）" },
  { key: "国家", 说明: "国家 / 地区" },
  { key: "客户等级", 说明: "A / B / C / D" },
  { key: "主联系人", 叫法: "所属联系人", 说明: "项目上选了主联系人（所属联系人）" },
  { key: "需求", 叫法: "需求（需求状态）", 说明: "项目画像的「需求状态」选了" },
  { key: "金额", 叫法: "预计成交金额", 说明: "项目金额（预计成交金额）大于 0" },
  // T-0610（Even E-1435 / E-1436）：完成「方案敲定」时要有底价，项目负责人自己填；要不要、填没填的判定在 base-price-required.ts
  { key: "底价", 说明: "项目负责人填了底价（要大于 0）；按结算金额提成的人、提成已线下结清的项目不用填" },
  { key: "预计成交日期", 说明: "项目的预计成交日期" },
  { key: "下一步时间", 说明: "项目的下一步时间" },
  { key: "本节点沟通", 叫法: "当前进程沟通", 说明: "在当前进程上记过至少一条沟通" },
  { key: "验收通过", 说明: "「验收通过」打了勾" },
  // M-必填-11（11-08）：交付验收认附件，不新加字段；有上传一份就算过（建议清单里取代「验收通过」）
  { key: "验收报告", 说明: "项目的「验收报告」里传了至少一个文件" },
  { key: "合同附件", 说明: "项目的「合同附件」里传了至少一个文件" },
  { key: "回款", 叫法: "当前回款", 说明: "项目上记了至少一笔回款（当前回款不为 0）" },
  { key: "痛点标注", 叫法: "痛点描述（痛点标注）", 说明: "项目的「痛点标注」写了内容" },
  { key: "项目方案", 说明: "项目的「项目方案」里传了至少一个文件" },
  { key: "合同已生效", 叫法: "合同状态（已生效）", 说明: "项目的「合同状态」是「已生效」" },
  // 客户 11-19 定稿：备货要选到「已备货」、物流要选到「已签收」才算（照「合同已生效」的写法）。
  // 物流状态是字典值：按默认项 id 认「已签收」那一项（管理员改了名也认，改名前存的旧名也认），见 dict.ts 已签收物流状态
  { key: "已备货", 叫法: "备货状态（已备货）", 说明: "项目的「备货状态」是「已备货」" },
  { key: "已签收", 叫法: "物流状态（已签收）", 说明: "项目的「物流状态」是字典里的「已签收」那一项（管理员改了名也认）" },
  // 11-01 按客户「项目阶段字段配置矩阵」补：都是系统里已有的列，判定同样是「占位值不算」
  { key: "下一步计划", 说明: "项目的下一步计划（记沟通时写的那句话）" },
  { key: "沟通三项", 叫法: "当前进程沟通（发起主体、沟通内容、沟通方式）", 说明: "在当前进程上至少一条沟通把发起主体、沟通内容、沟通方式三样都填了（缺一样不算）" },
  { key: "需求类型", 说明: "项目画像的「需求类型」至少选了一项" },
  { key: "需求描述", 叫法: "需求描述（成交需求）", 说明: "项目的「成交需求」写了内容" },
  { key: "分配方式", 说明: "新建时选了分配方式，或项目分配记录上有分配方式，或客户的「分配方式（客户）」选了" },
  { key: "项目名称", 说明: "项目名称写了" },
  { key: "所属客户", 说明: "项目挂在一位客户名下" },
  { key: "项目来源", 说明: "项目来源选了渠道（项目没选、跟客户来源走的也算）" },
  { key: "项目所在地", 说明: "项目所在地的国家 / 地区选了" },
  // 11-08 定（F-项目-14）：项目级别、项目标签各一列、各自填，互不关联。存过的「项目级别」一项照旧只看级别列，不会变成标签
  { key: "项目级别", 说明: "项目级别（S / A / B / C）选了" },
  { key: "项目标签", 说明: "项目标签（A 重点推进 / B 潜力跟进 / C 正常培育，可在字典里改）选了" },
  { key: "有效沟通", 叫法: "线索验证机制", 说明: "「线索验证」节点配的其他必填项都填了（没配就看需求状态）；11-05 起不再看「客户明确回复了」" },
  { key: "线索验证结果", 说明: "线索验证判了「有效线索」，且没在等复核 / 认领" },
  { key: "预算能力", 说明: "项目画像的「预算能力」选了" },
  { key: "价格感知", 说明: "项目画像的「价格感知」选了" },
  { key: "决策链路", 说明: "项目画像的「决策链路」选了" },
  { key: "采购周期", 说明: "项目画像的「采购周期」选了" },
  { key: "产品匹配", 说明: "项目画像的「产品匹配」选了" },
  { key: "价值认同", 说明: "项目画像的「价值认同」选了" },
  { key: "决策触达", 说明: "项目画像的「决策触达」选了" },
  { key: "竞品信息", 说明: "项目画像的「竞品信息」选了" },
  { key: "部署条件", 说明: "项目画像的「部署条件」选了" },
  { key: "场地现状", 说明: "项目画像的「场地现状」选了" },
  { key: "合同金额", 说明: "项目的合同金额大于 0" },
  { key: "定金金额", 说明: "项目的定金金额大于 0" },
  { key: "尾款结清", 说明: "「尾款结清」打了勾" },
  // 客户 11-19：「生产备货」新增备货状态，「物流运输」新增物流状态、物流单号（迁移 154）。
  // 这两项是「选了任一项就算」，留在目录里、存过的配置照认；建议清单用上面的「已备货」「已签收」（客户 11-19 定稿）
  { key: "备货状态", 说明: "项目的「备货状态」选了（未生产 / 生产中 / 已备货任一项）" },
  { key: "物流状态", 说明: "项目的「物流状态」选了（默认待发货 / 运输中 / 已签收，可在字典里改）" },
  { key: "物流单号", 说明: "项目的「物流单号」写了" },
  ...财务必填项们, // 财务板块各单加的项都在 finance-board/required-slots.ts，这里不再动（T-1056）
] as const satisfies readonly { key: string; 叫法?: string; 说明: string }[];
export type 必填项 = (typeof 必填项们)[number]["key"];
export const 必填项名们: readonly string[] = 必填项们.map((x) => x.key);

/**
 * 同一列上一宽一严的两项（客户 11-19 定稿）：严 = 要选到那一项才算（已备货、已签收），宽 = 选了任一项就算（备货状态、物流状态，旧的，存过的配置照认）。
 * 同一个节点两项一起配没有意义（严的齐了宽的一定齐），补填框还会对同一列摆两个下拉、后存的那行把值改回去：
 * 设置页选的时候互斥（宽严互斥），补填框按列去重（去掉宽的）
 */
export const 宽严对们: readonly { 宽: 必填项; 严: 必填项 }[] = [{ 宽: "备货状态", 严: "已备货" }, { 宽: "物流状态", 严: "已签收" }];
export const 是宽的 = (k: string) => 宽严对们.some((x) => x.宽 === k);

/** 一个节点的必填里同一列宽严都在时去掉宽的（老配置两项都配了：按严的走），顺序不变 */
export function 去掉宽的<T extends string>(们: readonly T[]): T[] {
  return 们.filter((k) => !宽严对们.some((x) => x.宽 === k && 们.includes(x.严 as T)));
}

/**
 * 设置页一个节点的多选改了（旧 → 新）：刚选上的那一项把同一列的另一项挤掉（选了严的去掉宽的，选了宽的去掉严的）；
 * 没新选、两项本来都在（老配置）的，留严的
 */
export function 宽严互斥(新: readonly string[], 旧: readonly string[]): string[] {
  let 果 = [...新];
  for (const { 宽, 严 } of 宽严对们) {
    if (!果.includes(宽) || !果.includes(严)) continue;
    const 去 = !旧.includes(宽) && 旧.includes(严) ? 严 : 宽;
    果 = 果.filter((k) => k !== 去);
  }
  return 果;
}
/**
 * 界面上的叫法：键名存在组织规则里不改，给人看的写明白在哪填（「需求」查需求状态、「本节点沟通」10-29 起叫当前进程沟通；
 * 11-01 按客户矩阵的字段名：金额 = 预计成交金额、回款 = 当前回款、主联系人 = 所属联系人…）。没写叫法的原样
 */
const 叫法表: Record<string, string> = Object.fromEntries(必填项们.flatMap((x) => ("叫法" in x ? [[x.key, x.叫法]] : [])));
export const 必填叫法 = (k: string) => 叫法表[k] ?? k;

/**
 * 能配必填的节点：除了最后一个（尾款结算后面只剩点结局，由人点成功交付 / 交付结清）。
 * 两套字典的并集：企业版节点 10-31 改了名，两套的名字都认
 */
const 去尾 = (字典: 阶段字典) => [...字典.节点们.线索, ...字典.节点们.商机, ...字典.节点们.订单].slice(0, -1);
const 企业版能配 = 去尾(企业版字典);
/** 再加改名表里的旧名（库里存过的 key，如当天上线版本存的 方案确认）：读配置时别被当成不认识的丢掉 */
const 旧名们 = Object.keys(企业版旧名换新名).filter((k) => 企业版能配.includes(企业版旧名换新名[k]));
export const 能配必填的节点: readonly string[] = [...new Set([...去尾(团队版字典), ...企业版能配, ...旧名们])];

/**
 * 默认建议（设置页「用建议清单」一键填上，部署手册写的默认配置就是这张）：11-01 按客户「项目阶段字段配置矩阵」整张重排。
 * key 用团队版节点名，设置页按 本套节点名 对到企业版新名（明确需求 = 痛点挖掘、共识方案 = 方案敲定、签约审批 = 合同审批、首款支付 = 首款到账、验收交付 = 交付验收）。
 *   - 客户第 31b 题（11-19 定）：节点必填只留业务字段——「当前进程沟通」三项（发起主体、沟通内容、沟通方式）和下一步计划、下一步时间
 *     不再进建议清单（11-01 那版每个节点都带这五项）；这五项还在目录里，设置里手动配、存过的配置照认
 *   - 客户 11-19 定稿：生产备货要「已备货」、物流运输要「已签收」+ 物流单号（迁移 154）；「选了就算」的备货状态、物流状态还在目录里，存过的配置照认
 *   - 客户 11-19 定稿：线索验证加「需求」（需求状态选了）
 *   - 项目级别、项目标签各是一项（11-08 定两列各自填，F-项目-14）：矩阵线索验证两项都必填；「线索验证机制字段」按有效沟通认（11-05 起 = 线索验证节点配的其他必填项都齐，见 有效沟通还差）
 *   - 尾款结算是最后一个节点，不能配：尾款结清、验收通过由「交付结清」结局硬拦（nodes.ts 改节点问题）
 *   - 交付验收（11-08 M-必填-11）：矩阵原写「验收材料」，定为「验收报告」附件，传一份就算；不再用「验收通过」勾（那一项还在目录里，存过的配置照认）
 *   - 方案敲定加「底价」（Even 12-18 E-1435、E-1436，T-0610）：完成这一步时要有，由项目负责人填
 *   - 线索流失、商机丢单要写原因，异常状态要选类别：结局校验本来就在服务端拦（nodes.ts 改节点问题），不走这张表
 */
export const 建议必填: Record<string, 必填项[]> = {
  潜客培育: ["需求类型", "需求", "分配方式", "项目名称", "所属客户", "主联系人", "项目来源", "项目所在地"],
  线索验证: ["需求描述", "需求", "有效沟通", "分配方式", "项目级别", "项目标签", "线索验证结果"],
  线索推进: ["需求"],
  明确需求: ["预算能力", "痛点标注"],
  共识方案: ["价格感知", "采购周期", "产品匹配", "竞品信息", "项目方案", "金额", "预计成交日期", "底价"],
  成交推进: ["决策链路", "价值认同", "决策触达"],
  签约审批: ["部署条件", "合同已生效"],
  签订合同: ["合同附件", "合同金额", "定金金额"],
  首款支付: ["回款"],
  生产备货: ["已备货"],
  物流运输: ["已签收", "物流单号"],
  安装实施: ["场地现状"],
  验收交付: ["验收报告"],
};

/** 算还差时要的数据（db.ts 读好传进来）。11-01 加的几样都可不传：没读 = 没填 */
export type 必填数据 = {
  项目: {
    node: string; contactId: string | null; nextStepAt: Date | string | null; expectedDealAt: Date | string | null; amount: number; remark: string | null; acceptancePassed: boolean; demandStatus?: string | null; assignMode?: string | null;
    name?: string | null; channelId?: string | null; addrCountry?: string | null; level?: string | null; projTag?: string | null; dealDemand?: string | null; nextStepText?: string | null;
    contractAmount?: number | null; depositAmount?: number | null; balanceSettled?: boolean;
    /** 备货状态、物流状态、物流单号（迁移 154，客户 11-19）；没读 = 没填 */
    stockStatus?: string | null; logisticsStatus?: string | null; trackingNo?: string | null;
  } & { [列 in 画像列]?: string | null };
  客户: {
    phone: string | null;
    extra: { country?: string | null; whatsapp?: string | null; wechat?: string | null; email?: string | null; source?: string | null; level?: string | null; alibabaId?: string | null } | null;
    /** 分配方式（客户）Customer.assignWay */
    assignWay?: string | null;
    /** 渠道触点 Customer.touchpoint（迁移 116，P-渠道-08）：「来源」有它也算齐 */
    touchpoint?: string | null;
    /**
     * 企业版客户页写的格（审核 11-18 P1-5：原来只读老外贸档案 extra，企业版页面不写那几格，填了也算没填）：
     * 国家 / 地区 Customer.addrCountry、来源渠道 Customer.channelId、客户本身的号（联系方式子表里 contactId 空的那几行）。没读 = 只看老格
     */
    addrCountry?: string | null;
    channelId?: string | null;
    contactMethods?: { kind: string; value: string }[];
  };
  /** 客户还在（所属客户）；没读 = 不在 */
  有客户?: boolean;
  /** 客户下的联系人；id、name 读了才看主联系人姓名是不是占位（11-03 A2-2） */
  联系人们: { id?: string; name?: string | null; phone?: string | null; email?: string | null; wechat?: string | null;
    /** 联系人的联系方式几行（座机、WhatsApp…也在这；11-17 起 AI 新线索卡能只记这些）。没读 = 只看老三格 */
    contactMethods?: { kind: string; value: string }[] }[];
  /** 挂在项目上的沟通各在哪个节点记的 */
  沟通节点们: string[];
  /** 挂在项目上的每条沟通：哪个节点记的、发起主体、内容、方式（沟通三项用） */
  沟通们?: { node: string; initiator: string | null; content: string | null; method: string | null }[];
  /** 项目「合同附件」里的文件数、记了几笔回款（10-31）；没读 = 0 */
  合同附件数?: number;
  回款笔数?: number;
  /** 痛点标注、合同状态（迁移 101，库里原样：老项目合同状态是空 = 起草中）、「项目方案」里的文件数；没读 = 没填 / 0 */
  痛点标注?: string | null;
  合同状态?: string | null;
  项目方案数?: number;
  /** 「验收报告」里的文件数（M-必填-11）；没读 = 0 */
  验收报告数?: number;
  /** 底价填没填、这个项目要不要（base-price-required.ts 读底价格，节点配了「底价」才读；不带数）；没读 = 没填 */
  底价?: { 填了: boolean; 不要: boolean };
  /** 需求类型（productNeeds 读出来的多选）；项目分配记录上的分配方式（最近一条有值的） */
  需求类型们?: string[];
  分配方式?: string | null;
  /** 「线索验证」节点配的必填项（算有效沟通用，11-05）；没读 / 没配 = 看需求状态 */
  线索验证必填?: 必填项[];
  /** 线索验证（EntLeadVerify）；没有这一行 = null */
  线索验证?: { verdict: string | null; finalResult: string | null; pending: string | null } | null;
  /**
   * 物流状态里算「已签收」的那几个名字（dict.ts 已签收物流状态：字典里那一项现在的名字 + 改名前的默认名）。
   * 没读 = 只认默认名「已签收」
   */
  已签收物流们?: readonly string[];
  /** 备货状态字典里现有的值（4.1 可加项；没读 = 原来三项）：「备货状态（选了任一项）」认这些 */
  备货状态值们?: readonly string[];
  /** 财务板块（finance-board/gate-db.ts 读）；总开关关着 = 不传 */
  财务?: 财务必填数据;
};

/** 项目画像单选项 → 项目上的列 */
const 画像列表 = {
  预算能力: "budgetLevel", 价格感知: "priceSense", 决策链路: "decisionChain", 采购周期: "purchaseCycle", 产品匹配: "productFit",
  价值认同: "valueFit", 决策触达: "decisionReach", 竞品信息: "competitor", 部署条件: "deployFit", 场地现状: "siteStatus",
} as const;
type 画像列 = (typeof 画像列表)[keyof typeof 画像列表];
/** 线索验证判有效写的值（lead-verify.ts） */
export const 有效线索判定 = "有效线索";

/**
 * 占位值（M-节点-05）：导入的老数据、手填的「暂无」「待定」「-」这些不算填了。比的时候去掉首尾空白、不分大小写。
 * 名单是我方默认，客户给了再加
 */
export const 占位值们: readonly string[] = [
  // 「暂未确认」11-09 起不在需求状态字典里了（M-必填-03）；留在名单里兜老数据和手填的这四个字
  "暂未确认", "暂无", "无", "没有", "未知", "不详", "待定", "待确认", "未确认", "未填", "未填写", "空",
  "-", "--", "---", "—", "——", "/", "\\", "?", "？", "n/a", "na", "none", "null", "nil", "tbd", "unknown", "0",
];
const 占位集 = new Set(占位值们.map((x) => x.toLowerCase()));
export const 是占位值 = (v: string | null | undefined) => 占位集.has(String(v ?? "").trim().toLowerCase());
/** 有合法值：不是空的、也不是占位值 */
const 有 = (v: string | null | undefined) => !!v && v.trim().length > 0 && !是占位值(v);

type 联系人行 = 必填数据["联系人们"][number];
/** 这位联系人一条联系方式都没有（读了号码的才算；没读 = 不算缺）。「所属联系人」要有至少一条联系方式，补填框、详情页靠它说清原因 */
export function 联系人缺联系方式(c: 联系人行): boolean {
  if (c.contactMethods === undefined) return false;
  return !(有(c.phone) || 有(c.email) || 有(c.wechat) || c.contactMethods.some((m) => 有(m.value)));
}

/** 「所属联系人」缺联系方式时的白话原因（补填框、项目详情页共用；名字另外带，这里只写不含名字的前后半句） */
export const 缺联系方式前半 = "所属联系人要至少有一条联系方式（比如手机、座机、微信）";
/** 没名字可带时的后半句（补填框、项目详情说明行、AI 话术共用） */
export const 缺联系方式后半 = "请给这位联系人补一条";

/** 项目上选了所属联系人、人在名单里、姓名不是占位、但没有联系方式 → 是哪一位（还差「所属联系人」的原因之一）；其余 null */
export function 所属联系人缺联系方式(d: 必填数据): { id: string; name: string | null } | null {
  if (!d.项目.contactId) return null;
  const c = d.联系人们.find((x) => x.id === d.项目.contactId);
  if (!c || (c.name != null && 是占位值(c.name)) || !联系人缺联系方式(c)) return null;
  return { id: c.id ?? d.项目.contactId, name: c.name ?? null };
}

export function 齐了(项: 必填项, d: 必填数据): boolean {
  const 财 = 财务加的齐了(项, d.财务);
  if (财 !== null) return 财;
  if (财务免了(项, d.项目.node, d.财务)) return true;
  const x = d.客户.extra;
  switch (项) {
    // 企业版的格在前（客户本身的号码几行、来源渠道、国家 / 地区，审核 11-18 P1-5），老外贸档案那几格照旧也算（老数据、别的版本）
    case "联系方式":
      return 有(d.客户.phone) || !!d.客户.contactMethods?.some((m) => 有(m.value)) || 有(x?.whatsapp) || 有(x?.wechat) || 有(x?.email) || 有(x?.alibabaId)
        || d.联系人们.some((c) => 有(c.phone) || 有(c.email) || 有(c.wechat) || !!c.contactMethods?.some((m) => 有(m.value)));
    case "来源": return !!d.客户.channelId || 有(d.客户.touchpoint) || 有(x?.source);
    case "国家": return 有(d.客户.addrCountry) || 有(x?.country);
    case "客户等级": return 有(x?.level);
    // 挂着的那位姓名是「未知」这类占位不算（11-03 A2-2）；没读姓名的照旧只看挂没挂。
    // 11-17 起联系人姓名可以空（AI 新线索卡）：不看名字填没填，看这位有没有至少一条联系方式（读了号码的才看；挂靠来的别家联系人不在名单里，照旧只看挂没挂）
    case "主联系人": {
      if (!d.项目.contactId) return false;
      const c = d.联系人们.find((x) => x.id === d.项目.contactId);
      if (!c) return true;
      if (c.name != null && 是占位值(c.name)) return false;
      return !联系人缺联系方式(c);
    }
    // 10-31 客户定：需求 = 需求状态选了表面触达 / 方向明晰 / 明确需求 / 共识痛点（字典可改名，按「选了」认，占位值不算），备注不再算；
    // 11-09 起「暂未确认」不在字典里了（M-必填-03），没选显示「—」
    case "需求": return 有(d.项目.demandStatus);
    case "金额": return d.项目.amount > 0;
    case "底价": return !!d.底价 && (d.底价.填了 || d.底价.不要);
    case "预计成交日期": return !!d.项目.expectedDealAt;
    case "下一步时间": return !!d.项目.nextStepAt;
    // 沟通挂的节点、项目的节点可能一边旧名一边新名（企业版 10-31 改名）：同一个节点就算
    case "本节点沟通": return 同名们(d.项目.node).some((n) => d.沟通节点们.includes(n));
    case "验收通过": return d.项目.acceptancePassed;
    case "验收报告": return (d.验收报告数 ?? 0) > 0;
    case "合同附件": return (d.合同附件数 ?? 0) > 0;
    case "建议成交价": return true; // 上面 财务加的齐了 已判，走不到这里
    case "回款": return (d.回款笔数 ?? 0) > 0;
    case "痛点标注": return 有(d.痛点标注);
    case "项目方案": return (d.项目方案数 ?? 0) > 0;
    case "合同已生效": return d.合同状态 === 生效的合同状态;
    case "下一步计划": return 有(d.项目.nextStepText);
    // 沟通三项要在同一条沟通上都有：这条缺方式、那条缺发起主体，拼不起来算齐
    case "沟通三项": {
      const 节们 = 同名们(d.项目.node);
      return (d.沟通们 ?? []).some((c) => 节们.includes(c.node) && 有(c.initiator) && 有(c.content) && 有(c.method));
    }
    case "需求类型": return (d.需求类型们 ?? []).some((v) => 有(v));
    case "需求描述": return 有(d.项目.dealDemand);
    // 11-01 会议 §1：建的时候选的分配方式（项目上的 assignMode）也算
    case "分配方式": return 有(d.分配方式) || 有(d.客户.assignWay) || 有(d.项目.assignMode);
    case "项目名称": return 有(d.项目.name);
    case "所属客户": return !!d.有客户;
    // 项目自己没选、跟客户来源走的也算有（项目页显示、渠道统计同一条：项目来源有值）
    case "项目来源": return 项目来源有值(d.项目.channelId, d.客户.channelId);
    case "项目所在地": return 有(d.项目.addrCountry);
    case "项目级别": return 有(d.项目.level);
    case "项目标签": return 有(d.项目.projTag);
    case "有效沟通": return 有效沟通还差(d).length === 0;
    // 判了有效、没在等复核 / 销售认领（总管理终判有效后 verdict 先写成有效线索、还等销售认领）
    case "线索验证结果": return !!d.线索验证 && !d.线索验证.pending && (d.线索验证.verdict === 有效线索判定 || d.线索验证.finalResult === 有效线索判定);
    case "预算能力": case "价格感知": case "决策链路": case "采购周期": case "产品匹配":
    case "价值认同": case "决策触达": case "竞品信息": case "部署条件": case "场地现状":
      return 有(d.项目[画像列表[项]]);
    case "合同金额": return (d.项目.contractAmount ?? 0) > 0;
    case "定金金额": return (d.项目.depositAmount ?? 0) > 0;
    case "尾款结清": return !!d.项目.balanceSettled;
    // 备货状态只认三项里的（认不出的值不算）
    case "备货状态": return d.备货状态值们 ? !!d.项目.stockStatus && d.备货状态值们.includes(d.项目.stockStatus) : 是备货状态(d.项目.stockStatus);
    case "物流状态": return 有(d.项目.logisticsStatus);
    case "物流单号": return 有(d.项目.trackingNo);
    case "已备货": return d.项目.stockStatus === 已备货的备货状态;
    case "已签收": return 有(d.项目.logisticsStatus) && (d.已签收物流们 ?? [默认已签收]).includes(d.项目.logisticsStatus!);
  }
}

/** 有效沟通不看这两样：一个是它自己，一个是线索验证判了没有（判有效要先有有效沟通，算进来就转圈了） */
const 不算有效沟通的: readonly 必填项[] = ["有效沟通", "线索验证结果"];
/**
 * 有效沟通还差哪几样（11-05，客户确认去掉「客户明确回复了吗」之后的判法）：
 * 「线索验证」节点配了必填 → 除了上面两样，配的都要齐；没开节点推进或没配 → 看需求状态选了没有
 */
export function 有效沟通还差(d: 必填数据): 必填项[] {
  return 有效沟通要的(d.线索验证必填).filter((项) => !齐了(项, d));
}

/** 有效沟通要齐哪几样（不管填没填）：线索验证节点配的（去掉上面两样），没配 = 只看需求状态。线索验证面板的「判定依据」照这份写 */
export function 有效沟通要的(线索验证必填: readonly 必填项[] | undefined): 必填项[] {
  const 配 = (线索验证必填 ?? []).filter((项) => !不算有效沟通的.includes(项));
  return 配.length ? 配 : ["需求"];
}

/** 这个节点配了哪几样（没开 = 空）。项目存的旧名、配置里的旧 key 都按同一个节点认（企业版 10-31 改名） */
export function 节点必填(规则: 组织规则, node: string): 必填项[] {
  if (!规则.节点推进.开) return [];
  // 隐藏潜客培育（M-节点-12 ②）：原必填并到线索验证、默认选填（线索验证要不要必填由总管理自己勾），潜客培育这一格不再按必填走
  if (规则.阶段.隐藏潜客培育 === true && 同名们(node).includes("潜客培育")) return [];
  const 必填 = 规则.节点推进.必填;
  return 加固定必填(node, 必填[node] ?? 同名们(node).map((n) => 必填[n]).find(Boolean) ?? []) as 必填项[];
}

/** 开了、至少一个节点配了：才按新规矩走（读库、拦手动推进） */
export function 节点推进生效(规则: 组织规则): boolean {
  return 规则.节点推进.开 && (有固定必填() || Object.values(规则.节点推进.必填).some((l) => l.length > 0));
}

/**
 * 节点推进管不管这个项目。客户 11-19 最新口径（第 25 题那版是「只对开关之后新建的项目生效」）：
 * 「不论是存量项目还是新增项目都需要按这一规则执行」——我们的理解：存量、新建都管（待客户确认）；范围默认「全部」，开着就管所有项目。
 * 范围 =「新建」（第 25 题那版，留作设置项）：项目建在生效时刻之后（同一毫秒也算之后）才管；生效时刻没记 = 照样都管。
 * 不管的项目：配了必填也不拦往前推、填齐也不自动推、项目页不列还差——和开关关着时一样。
 * 「线索验证」的有效沟通门槛（stage-gates.ts 企业版推进关）还在，但不管的项目不用线索验证配的必填、只看需求状态（T-0881）；前两节点要沟通照旧按全局规则走，不看这个
 */
export function 节点推进管(规则: 组织规则, p: { createdAt: Date | string }): boolean {
  if (!规则.节点推进.开) return false;
  const 起 = 只管新建之后(规则);
  if (!起) return true;
  return new Date(p.createdAt).getTime() >= Date.parse(起);
}

/** 范围是「只管开启之后新建的」且记了生效时刻：给那个时刻（查库时加 createdAt 条件用）；别的情况 = null，全部项目都管 */
export function 只管新建之后(规则: 组织规则): string | null {
  return 规则.节点推进.范围 === "新建" ? 规则.节点推进.生效于 ?? null : null;
}

/**
 * 订单阶段且是导入来的项目，豁免节点必填（Even E-735 / E-737）：
 * 手动推节点不拦、项目页不列「还差」、试算不算「会被拦」、看板预检不拦；
 * 只免节点必填：交付结清硬门（尾款结算 + 勾尾款结清 + 验收）不放，线索 / 商机不豁免；
 * 自动推进 / 回收预演调用时不传「导入的」= 不豁免，行为照旧。
 */
export function 豁免节点必填(p: { phase?: string | null; 导入的?: boolean }): boolean {
  return p.phase === "订单" && !!p.导入的;
}

/** 这个项目在它现在的节点上按必填走：没豁免、节点推进管它、这个节点配了至少一样。拦手动推、自动推、项目页还差、看板预检都走这一个 */
export function 项目按必填走(规则: 组织规则, p: { node: string; createdAt: Date | string; phase?: string | null; 导入的?: boolean }): boolean {
  return !豁免节点必填(p) && 节点推进管(规则, p) && 按必填走(规则, p.node);
}

/** 现在这个节点还差哪几样（按配的顺序）；空 = 齐了。没配的节点永远空 */
export function 还差(规则: 组织规则, d: 必填数据): 必填项[] {
  return 节点必填(规则, d.项目.node).filter((项) => !齐了(项, d));
}

/** 这个节点按必填走：开了、配了至少一样 */
export function 按必填走(规则: 组织规则, node: string): boolean {
  return 节点必填(规则, node).length > 0;
}

/** 缺节点必填被拦的那整句；后面的 = 功能包补的原因。差项里有所属联系人、且是挂着的联系人没联系方式：追加白话原因（别的差项、联系人没选时原话不变） */
export function 拼缺必填话(节点: string, 差: readonly 必填项[], 数据: 必填数据, ...后面: (string | null)[]): string {
  const 因 = 差.includes("主联系人") && 所属联系人缺联系方式(数据) ? `${缺联系方式前半}，${缺联系方式后半}` : null;
  return `「${节点}」还差必填：${[差.map(必填叫法).join("、"), 因, ...后面].filter(Boolean).join("；")}；补齐再推`;
}
