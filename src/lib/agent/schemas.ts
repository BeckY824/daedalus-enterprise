/**
 * 每个工具的参数表（JSON Schema）。
 *
 * 两个调用方各用一半：
 *   - **原生 function calling**（run.ts）：这套 schema 直接当 `tools` 发给模型。
 *     模型不再需要「按我们规定的格式吐一段 JSON」，走的是它自己训练过的那条路——
 *     小模型在这件事上的成功率差别很大（2026-09-18 实测：flash 模型 226 个 prompt token
 *     就正确选中了 list_channels，而 JSON 协议那条路上它想了 70 多秒还选错）
 *   - **MCP**（lib/mcp/tools.ts）：只取只读那几个开出去
 *
 * 和 tools.ts 里那串 `args` 样例的关系：那串是给**人**看的（也顺带塞进提示词），
 * 这里是给**机器**看的。同一件事写两遍不理想，但样例字符串里那些「可空」「或者」
 * 是 schema 表达不了的口语，而 schema 里的类型又是样例说不清的——留两份，各自完整。
 */

import { 表们, 运算符, 关联们 } from "./query";
import { 按本页说法 } from "../ai-page-filters";
import { 线索号码种类, 线索号码说明 } from "./proposals";

export type Schema = {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties: false;
};

/**
 * 说明可以不给：字段名已经说清楚的（customerName、remark）就只留类型。
 * 这张表每一步决策都整张送（2026-10-25 量过：参数 8.5k 字，比工具说明多一倍多），
 * 所以这里只写字段名说不清的事；问法举例写在工具说明里，propose_* 的取值看系统提示里的取值表，
 * 不在这儿再抄一遍。没进 required 的就是可空，不用再写「可空」。
 */
const 类型 = (type: string) => (说明?: string) => (说明 ? { type, description: 说明 } : { type });
const 串 = 类型("string");
const 数 = 类型("number");
const 真假 = 类型("boolean");

/** 只读的十二个（0.39 加了 query_records）。MCP 开出去的就是这一组 */
export const 只读SCHEMAS: Record<string, Schema> = {
  search_customers: {
    type: "object",
    properties: {
      query: 串("关键词"),
      channelName: 串("渠道名"),
      ownerName: 串("负责销售姓名"),
      followStatus: 串(),
      decisionStatus: 串(),
      createdFrom: 串("建档起 YYYY-MM-DD"),
      createdTo: 串("建档止，含当天"),
      expectedSignFrom: 串("预计签约起 YYYY-MM-DD"),
      expectedSignTo: 串("预计签约止，含当天"),
      mine: 真假("只看我负责的"),
      scope: { type: "string", enum: ["mine", "team", "pool"], description: "mine 我负责的（首页默认）/ team 我看得到的、不含公海 / pool 公海" },
      hist: 真假("scope=pool 时 true 连历史导入默认隐藏的客户一起查；默认不含，回答里写明「不含已隐藏的 N 位」"),
      recycleWithinDays: { type: "integer", minimum: 0, maximum: 3650, description: "N 天内会进公海的客户：即将回收的，加上沉睡待定里按现在的动静（再没有有效沟通）最早进公海日在 N 天内的（0 = 已到天数、等提醒发够就进）；按剩余天数从近到远排，每行带 回收.回收日 / 回收.剩余天数" },
      recycleSort: 真假("true = 只列即将回收的、按剩余天数从近到远排（不限天数）"),
    },
    additionalProperties: false,
  },
  get_customer: {
    type: "object",
    properties: { id: 串("客户 id"), name: 串("或给姓名，重名会让你挑") },
    additionalProperties: false,
  },
  query_metric: {
    type: "object",
    properties: {
      metric: 串("leads_count / lead_conversion / customers_count / contract_amount / contract_count / followups_count"),
      groupBy: 串("该指标能用的维度见工具说明"),
      from: 串("YYYY-MM-DD"),
      to: 串("YYYY-MM-DD"),
      listParts: 真假("签约金额 / 单数追问「怎么来的」时给 true，列出组成这个数的那几笔"),
      负责人: 串("某位同事的全名（可空；只看他一个人的签约数：总数和组成都只算他名下的；查不到 / 重名会说清）"),
      按本页: 真假(按本页说法),
    },
    required: ["metric"],
    additionalProperties: false,
  },
  find_person: {
    type: "object",
    properties: { name: 串("原样传，不要截短") },
    required: ["name"],
    additionalProperties: false,
  },
  my_recap: {
    type: "object",
    properties: { days: 数("recent 时最近几天，默认7，1~90"), period: { type: "string", enum: ["recent", "this_month", "last_month", "this_week", "last_week"], description: "月/周按自然日历；recent 按最近 days 天" } },
    additionalProperties: false,
  },
  get_watchlist: { type: "object", properties: { scope: { type: "string", enum: ["mine", "team"], description: "默认 mine" } }, additionalProperties: false },
  get_my_plans: { type: "object", properties: {}, additionalProperties: false },
  list_channels: {
    type: "object",
    properties: { keyword: 串(), includeInactive: 真假("连停用的一起列"), sortBy: { type: "string", enum: ["签约额", "客户数"], description: "问哪个渠道签约 / 客户最多必传：全部渠道排好再取前 50" } },
    additionalProperties: false,
  },
  list_leads: {
    type: "object",
    properties: { keyword: 串("名称 / 联系人 / 电话"), status: 串(), source: 串() },
    additionalProperties: false,
  },
  list_projects: {
    type: "object",
    properties: {
      phase: 串("线索 / 商机 / 订单"),
      node: 串("当前进程名"),
      result: 串("线索流失 / 丢单 / 成功交付（企业版叫交付结清） / 异常状态 / 全部；不填只看进行中"),
      ownerName: 串("负责人姓名"),
      keyword: 串("项目名或客户名"),
      idleDays: 数("至少几天没动"),
      pooled: 真假("只看公海里的"),
    },
    additionalProperties: false,
  },
  list_users: {
    type: "object",
    properties: { keyword: 串(), includeInactive: 真假("连停用的一起列") },
    additionalProperties: false,
  },
  list_contracts: {
    type: "object",
    properties: {
      from: 串("YYYY-MM-DD"),
      to: 串("YYYY-MM-DD，含当天"),
      customerName: 串(),
      ownerName: 串(),
      channelName: 串(),
    },
    additionalProperties: false,
  },
  /**
   * 通用查询（0.39）。结构比别的工具复杂，但**复杂的是形状不是自由度**：
   * 表名、字段名、运算符、关联路径全是白名单里的词，填错了
   * `lib/agent/query.ts` 会退回一句「能用的是这些」，照着改一次就对。
   *
   * 这里刻意不把白名单枚举进 schema：九张表几十个字段铺开会把 prompt 撑爆，
   * 而小模型面对一张超长的枚举表反而更容易挑错。名单写在工具说明里，
   * 填错一次由错误信息纠正——一次往返，比每轮都背一遍便宜。
   */
  query_records: {
    type: "object",
    properties: {
      // 批次 20b：表、运算改成枚举（原来是自由文本，说明里还漏了项目、卡点等十几张表）。只用项目时线索 / 商机 / 签约由校验挡回并指路
      表: { type: "string", enum: Object.keys(表们), description: "查哪张表，只能是这几个之一（只用项目的家没有线索 / 商机 / 签约，查项目按阶段筛）" },
      条件: {
        type: "array",
        description: "彼此是「且」",
        items: {
          type: "object",
          properties: {
            字段: 串("中文字段名，如 跟进状态；能用的见工具说明，填错会返回可用字段"),
            运算: { type: "string", enum: Object.keys(运算符), description: "日期只能用 不早于/不晚于/最近天数/为空/非空；固定取值和人用 等于/属于" },
            值: { description: "运算为 为空/非空 时不填；属于 时给数组；最近天数 时给天数；日期写 YYYY-MM-DD" },
          },
          required: ["字段", "运算"],
        },
      },
      关联: {
        type: "object",
        description: "跨一张表筛选（只能跨一张）",
        properties: {
          路径: { type: "string", enum: Object.keys(关联们), description: "从「表」出发的那一跳，如 项目.客户 / 联系人.客户 / 跟进记录.客户" },
          条件: { type: "array", description: "形状同上", items: { type: "object" } },
        },
        required: ["路径", "条件"],
      },
      排序: {
        type: "object",
        properties: { 字段: 串(), 降序: 真假("默认 true") },
        required: ["字段"],
      },
      取: 数("最多 50，默认 20"),
      只计数: 真假("只要条数时给 true"),
      分组: 串("按此字段分组计数，不能按日期"),
      hist: 真假("只对「公海」表：true 连历史导入默认隐藏的客户一起查；默认不含，回答里写明「不含已隐藏的 N 位」"),
      含停用: 真假("只对「组织成员」/「同事」表：默认 false 只数在职；问停用 / 离职的人才给 true"),
      按本页: 真假(`${按本页说法}（查「公海」表、按「进公海时间」查「项目」表时不给也按这一页）`),
    },
    required: ["表"],
    additionalProperties: false,
  },
  search_followups: {
    type: "object",
    properties: { keyword: 串(), days: 数("只看最近几天"), mine: 真假("只看我记的") },
    required: ["keyword"],
    additionalProperties: false,
  },
};

/**
 * 建议卡那几个。**只在我们自己的 agent 里用**，不走 MCP——
 * 它们产出的是一张要人点确认的卡片，而别人的客户端里没有那张卡。
 *
 * `reason` 一律必填：卡片上要显示「为什么建议这么做」，没有理由的建议卡
 * 人没法判断该不该点。
 */
const 理由 = "一句话理由";
const 币种 = "币种代码如 USD；空 = 看 amount 里写的记号（没写或记号也能算本位币 = 本位币，写了别的币种记号 = 按记号）";

export const 建议SCHEMAS: Record<string, Schema> = {
  propose_status_change: {
    type: "object",
    properties: { id: 串("客户 id"), to: 串("新状态"), reason: 串(理由) },
    required: ["id", "to", "reason"],
    additionalProperties: false,
  },
  propose_followup: {
    type: "object",
    properties: {
      id: 串("客户 id"),
      type: 串("跟进类型"),
      title: 串("一句话标题"),
      content: 串("这次聊了什么，写成完整一句"),
      occurredAt: 串("已经发生的时间 YYYY-MM-DD HH:mm，不给算刚刚"),
      reason: 串(理由),
    },
    required: ["id", "type", "content", "reason"],
    additionalProperties: false,
  },
  propose_plan: {
    type: "object",
    properties: {
      id: 串("客户 id"),
      subject: 串("下次谈什么"),
      plannedAt: 串("YYYY-MM-DD HH:mm"),
      method: 串("计划方式"),
      改下一步: 真假("只有聊天里说清是把原来约好的那件换个日子才给 true；新的事、后续的事（如寄样之后的回访）不给；拿不准不给"),
      reason: 串(理由),
      日期依据: 串("员工原话里说这次计划时间的那几个字，照抄；没说就不填"),
    },
    required: ["id", "subject", "plannedAt", "reason"],
    additionalProperties: false,
  },
  propose_lead: {
    type: "object",
    properties: {
      name: 串("线索名称 / 客户名称（组织 / 公司），不知道就空着；不要填号码、联系人姓名"),
      contact: 串(),
      source: 串("来源 / 渠道：人说了从哪来（平台、展会、渠道名）就原样给，卡上按渠道名认"),
      status: 串(),
      remark: 串("备注；国家 / 城市 / 地址 / 职位 / 下一步 / 分给谁不要写进这里，用各自的格；需求、预算写这里"),
      assignTo: 串("分给谁：人说了交给哪位同事跟就原样给姓名，没说不给；卡上认出那一位才预选，人确认"),
      country: 串("国家 / 地区，人提到才给"),
      province: 串("省 / 州，人提到才给"),
      city: 串("城市，人提到才给；给了城市就把国家也给上（国内城市给「中国」）"),
      district: 串("区 / 县 / 县级市，人提到才给"),
      address: 串("详细地址（街道门牌），人提到才给"),
      position: 串("联系人职位，人提到才给"),
      指定回复开始: 串("客户要求什么时候联系（开始），北京时间 YYYY-MM-DD HH:mm，人提到才给"),
      指定回复结束: 串("客户要求联系的截止时间，北京时间 YYYY-MM-DD HH:mm，人提到才给"),
      // 电话 / 微信 / 邮箱 / WhatsApp 11-17 起都放 numbers（类型 + 号码）；老卡的那几格 buildProposal 照收
      numbers: {
        type: "array",
        description: 线索号码说明,
        items: {
          type: "object",
          properties: { type: { type: "string", enum: 线索号码种类.map((x) => x.名) }, value: 串("号码 / 账号原样") },
          required: ["type", "value"],
          additionalProperties: false,
        },
      },
      nextAt: 串("下一步时间 YYYY-MM-DD 或 YYYY-MM-DD HH:mm，人提到才给；人没说钟点就只给日期，不要编钟点"),
      日期依据: 串("员工原话里说下一步时间的那几个字，照抄；没说就不填"),
      nextStep: 串("下一步计划，一句话"),
      bizLine: { type: "string", enum: ["内贸", "外贸", "暂不分配"], description: "业务线，有把握才给" },
      regionTo: { type: "array", items: { type: "string", enum: ["客户", "联系人", "项目"] }, description: "国家 / 省 / 城市是谁的：客户所在区域 / 联系人所在区域 / 项目所在地；说不清（比如只说「摩洛哥客户」）就不给，让人在卡上选" },
      reason: 串(理由),
    },
    // 客户名称选填（11-19）：不知道名字也能出卡，name 不放必填
    required: ["reason"],
    additionalProperties: false,
  },
  propose_customer_update: {
    type: "object",
    properties: {
      id: 串("客户 id"),
      changes: { type: "object", description: "只写要改的项；remark（备注）只给要加的那句，服务端接在旧备注后面，人明说改成 / 清空才给整段" },
      reason: 串(理由),
    },
    required: ["id", "changes", "reason"],
    additionalProperties: false,
  },
  propose_contract: {
    type: "object",
    properties: { id: 串("客户 id"), amount: 数("签约金额"), currency: 串(币种), signedAt: 串("YYYY-MM-DD"), remark: 串(), reason: 串(理由) },
    required: ["id", "amount", "signedAt", "reason"],
    additionalProperties: false,
  },
  propose_channel_update: {
    type: "object",
    properties: {
      channelName: 串("渠道名"),
      ownerName: 串("新负责人姓名"),
      phone: 串(),
      remark: 串(),
      reason: 串(理由),
    },
    required: ["channelName", "reason"],
    additionalProperties: false,
  },
  // 项目类建议卡（全页面 AI 写入，企业版只用项目时才给）：按名字找，找到不止一个卡上让人挑
  propose_project_node: {
    type: "object",
    properties: { project: 串("项目名或客户名"), projectId: 串(), 目标: 串("进程名 / 出口 / 结局 / 下一步 / 终止"), 原因: 串("流失、丢单原因或异常备注"), 异常类别: 串(), 签约日期: 串("推进到订单时人明说的签约日期 YYYY-MM-DD（昨天、上周五按日期对照换算）；交期等别的日期、没说、写错的、未来的都不填"), reason: 串(理由) },
    required: ["目标", "reason"],
    additionalProperties: false,
  },
  propose_project_followup: {
    type: "object",
    properties: { project: 串("项目名或客户名"), projectId: 串(), type: 串("沟通方式"), content: 串(), 下一步: 串(), 下一步时间: 串("YYYY-MM-DD 或 YYYY-MM-DD HH:mm，人没说钟点就只给日期"), 日期依据: 串("员工原话里说下一步时间的那几个字，照抄；没说就不填"), reason: 串(理由) },
    required: ["content", "reason"],
    additionalProperties: false,
  },
  propose_blocker_add: {
    type: "object",
    properties: {
      project: 串("项目名或客户名"), projectId: 串(), 卡点类型: 串(), 影响等级: 串(),
      // 11-19：卡点不再有标题、卡在哪儿；阻碍原因必填，卡在哪儿写进沟通内容
      阻碍原因: { type: "array", items: { type: "string" }, description: "阻碍原因名，一个或几个；尽量用设置里已有的" },
      type: 串("沟通方式"), content: 串("沟通内容，卡在哪儿写在这里"), 下一步: 串(), 下一步时间: 串("YYYY-MM-DD 或 YYYY-MM-DD HH:mm，人没说钟点就只给日期"), 日期依据: 串("员工原话里说下一步时间的那几个字，照抄；没说就不填"), reason: 串(理由),
    },
    required: ["卡点类型", "阻碍原因", "content", "reason"],
    additionalProperties: false,
  },
  propose_blocker_resolve: {
    type: "object",
    properties: { project: 串("项目名或客户名"), blocker: 串("卡点编号或描述关键词"), solution: 串(), result: 串(), reason: 串(理由) },
    required: ["reason"],
    additionalProperties: false,
  },
  propose_payment_add: {
    type: "object",
    properties: { project: 串("项目名或客户名"), projectId: 串(), paidAt: 串("YYYY-MM-DD"), amount: 数(), currency: 串(币种), reason: 串(理由) },
    required: ["paidAt", "amount", "reason"],
    additionalProperties: false,
  },
  propose_payment_delete: {
    type: "object",
    properties: { project: 串("项目名或客户名"), projectId: 串(), paidAt: 串("YYYY-MM-DD"), amount: 数(), reason: 串(理由) },
    required: ["reason"],
    additionalProperties: false,
  },
  propose_lead_verify: {
    type: "object",
    properties: {
      project: 串("项目名或客户名"), projectId: 串(), 判: 串("这一步的判定"), 说明: 串(), 无效原因: 串(),
      下一步时间: 串("YYYY-MM-DD"), 日期依据: 串("员工原话里说下一步时间的那几个字，照抄；没说就不填"), 计划内容: 串(), reason: 串(理由),
    },
    required: ["reason"],
    additionalProperties: false,
  },
  propose_contact_update: {
    type: "object",
    properties: {
      contact: 串("联系人姓名"), customer: 串("所属客户名"),
      改: {
        type: "array",
        items: { type: "object", properties: { field: 串("姓名 / 职位 / 备注 / 性别 / 生日 / 爱好 / 地址"), value: 串() }, required: ["field", "value"] },
      },
      reason: 串(理由),
    },
    required: ["contact", "改", "reason"],
    additionalProperties: false,
  },
  propose_customer_delete: {
    type: "object",
    properties: { customer: 串("客户名"), id: 串(), reason: 串(理由) },
    required: ["reason"],
    additionalProperties: false,
  },
};

/**
 * 只给写不了的人的那一个（设计语言 HC-2b，tools.ts 的 say_read_only）：不查数、不出卡，
 * 只让服务端在回答里带「拒了写」的标记。不进 只读SCHEMAS——MCP 不开它
 */
export const 只读说明SCHEMAS: Record<string, Schema> = {
  explain_system_usage: { type: "object", properties: { question: { type: "string" } }, additionalProperties: false },
  say_read_only: { type: "object", properties: {}, additionalProperties: false },
  // 教练主题（T-0888）：不进 只读SCHEMAS，MCP 不带
  list_coach_topics: { type: "object", properties: { project: { type: "string" }, projectId: { type: "string" }, page: { type: "number" } }, additionalProperties: false },
};

export const SCHEMAS: Record<string, Schema> = { ...只读SCHEMAS, ...建议SCHEMAS, ...只读说明SCHEMAS };
