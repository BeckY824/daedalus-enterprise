/**
 * 当前页是什么，一句话。给全局 AI 面板当上下文用。
 *
 * **必须看得见、点得掉**：面板顶上把这句话摆出来，旁边一个 ×。
 * 用户得知道 AI 看到了什么——一个隐形的上下文，答歪了没人能解释为什么。
 *
 * 纯函数、不引 next：路由是字符串，测得起来。
 * 只认一级路由；客户详情页的名字由调用方补（那要查库，不是路径能知道的）。
 *
 * ---
 *
 * **每一页还要说清「这一页的数据用哪个工具查」。** 2026-09-19 报上来的：
 * 在线索页问「Steven 是哪家公司的？」，模型连着四次 `search_customers()` 空参数，
 * 一条都没查着就中断了——Steven 是那条线索的联系人，在 Lead 表里，
 * 而 `search_customers` 翻的是 Customer 表，两张表。
 *
 * `list_leads` 的工具说明里其实**已经**写着「线索和客户是两张表，别用 search_customers 找线索」，
 * 没用：十一个工具的说明一起摆在模型面前，它按名字的字面意思挑，「搜客户」看着最像「找人」。
 * 小模型在这一步上不可靠，所以不能只靠工具自己的说明——
 * 人正站在哪一页是我们**确定知道**的信息，把它兑换成一句指名道姓的话，
 * 比让模型每次重新推理一遍稳得多（和 agent/intents.ts 是同一个思路）。
 */
import { DEFAULT_BUSINESS, statusLabel, type BusinessConfig } from "@/lib/business-config";
import { 客户页面筛选键, 客户页有没带上, 公海筛选说法, 公海页不是筛选, type 公海页面筛选, type 页面客户筛选 } from "@/lib/ai-page-filters";
import { 三态显示名 } from "@/lib/enterprise/tri-state-label";
export type 页面上下文 = {
  /** 这一页叫什么，不带筛选。落库时当对话标题的前缀用 */
  名: string;
  /** 面板顶上那一行，给人看 */
  标签: string;
  /** 塞进提问里的那句，给模型看。空串 = 这一页没有值得带的上下文 */
  提示: string;
  /**
   * 这一页的范围，结构化的那份。给意图直连用：「明杰哥的电话」在渠道页上，
   * 明杰哥又正列在表里，那就直接 list_channels(keyword=明杰哥)，不问模型。
   * 只有登记了 `查一个` 的页面才有。
   */
  范围?: 页面范围;
};

export type 页面范围 = {
  /** 客户页上还有筛选没带上 */
  未带上?: boolean;
  /** 这一页那张表叫什么，给人看 */
  表: string;
  /** 查这一页上某一条记录该用的工具，和它收名字的那个参数 */
  工具: string;
  参数: string;
  /** 这一页上正列着的名字 */
  名字: string[];
  /** 客户页的完整有效条件；服务端重新收白名单，并与实际列表共用查询。 */
  筛选?: 页面客户筛选;
  /** 公海页地址栏上的筛选（含不认识的），服务端认（lib/agent/pool-page-scope.ts）。没筛也带空的：说明人就在公海页上 */
  公海筛选?: 公海页面筛选;
};

type 页 = {
  名: string;
  提示: string;
  /**
   * 这一页的数据该用哪个工具查。
   * **加一页就必须填它**，否则那一页的面板会退回「凭工具名字猜」——
   * 不报错，只是像线索页那样连查四次空的。tests/ai-context-page.test.ts 会对一遍。
   */
  工具?: string;
  /** 光给工具名不够时补一句：这一页的东西在库里到底是什么 */
  提醒?: string;
  /**
   * 那个默认工具**答不了什么**，以及该换成谁。
   *
   * 2026-09-19 报上来的：在数据页问「新增的客户是谁？」答不出来。
   * 因为这一页指的是 `query_metric`，而它返回的是 `{metric, rows:[{label,value}]}`
   * ——**只有聚合数字，没有姓名也没有 id**，「是谁」它天生答不了。
   * 而指路那句原话还写着「别挑别的工具试」，等于把出路也堵死了。
   *
   * 那句话本来是为线索页写的（要点是「别用 search_customers 查线索表」），
   * 一刀切套到每一页就成了这个样子。默认工具不是万能的，答不了的要写明去哪儿。
   */
  补?: string;
  /**
   * 「查这一页上的某一条」怎么查：工具名 + 收名字的那个参数。
   * 有它，这一页的名字才会被带给模型，意图直连才认得「X 的电话」这种问法。
   * 没它的页（数据页、跟进记录页）名字带过去也没有一个能按名字查的工具，不如不带。
   */
  查一个?: { 工具: string; 参数: string };
};

const 一级: Record<string, 页> = {
  "/dashboard": { 名: "首页", 提示: "" },
  "/overview": {
    名: "数据",
    提示: "用户正在看数据概览页",
    工具: "query_metric",
    补: "**query_metric 只给数，不给名单**——问「是谁」「有哪些」「列出来」时改用 search_customers（客户）或 query_records（别的表）。",
  },
  "/leads": {
    名: "线索",
    提示: "用户正在看线索列表",
    工具: "list_leads",
    查一个: { 工具: "list_leads", 参数: "keyword" },
    提醒: "线索和客户是**两张不同的表**。这一页上出现的名字（含「联系人」那一列）都在线索表里，search_customers 一条也查不到。",
  },
  "/customers": { 名: "客户", 提示: "用户正在看客户列表", 工具: "search_customers", 查一个: { 工具: "search_customers", 参数: "query" } },
  "/channels": {
    名: "渠道",
    提示: "用户正在看渠道列表",
    工具: "list_channels",
    查一个: { 工具: "list_channels", 参数: "keyword" },
    提醒: "这一页上的每个名字都是**一个渠道**（合作方、中介、转介绍人），不是客户，也不是渠道负责人；渠道自己有电话和备注，list_channels 直接给。",
  },
  "/contacts": {
    名: "联系人",
    提示: "用户正在看联系人列表",
    /*
      0.39 之前这里指的是 get_customer，提醒写着「联系人没有单独的查询工具」——
      那时是实话：十一个只读工具一个都不管 Contact 表。
      query_records 上了之后这个洞补上了，这一页终于有对应的工具。
      仍然保留「问某一位学员的联系人走 get_customer」那条岔路：
      那时人问的其实是那位学员，通用查询给不出他的跟进时间线。
    */
    工具: "query_records（表=联系人）",
    提醒: "联系人在自己的一张表里，search_customers 查不到他们。问某一位客户有哪些联系人时另说——那走 search_customers 再 get_customer。",
  },
  // 团队版项目模式（开关开着左栏才有）；list_projects 也只在项目模式交给模型
  "/projects": { 名: "项目", 提示: "用户正在看项目看板（每张卡一个项目，按阶段分列；点开是项目详情）", 工具: "list_projects", 查一个: { 工具: "list_projects", 参数: "keyword" } },
  // 企业版统一公海（2026-10-29，P7）：客户公海 + 项目公海一张表，按公海属性分四池（11-11：线索池 / 商机池 / 订单池 / 客户池，规矩在 unified-pool.ts 归池）
  "/pool": {
    名: "公海",
    提示: "用户正在看公海（没人负责的客户和项目，按公海属性分四个池：线索池、商机池、订单池是整位没人负责的客户，按名下项目从低往高定（有没结束的线索项目或一个项目都没有算线索池，其次商机、订单；订单池多是导入的已成交老客户）；客户池是客户有负责人、名下有项目放在公海给别人做的，一位客户一行；全部 = 四个池之和）",
    工具: "search_customers",
    查一个: { 工具: "search_customers", 参数: "query" },
    提醒: "这一页每行要么是公海里的一位客户，要么是客户池里一位客户在公海的项目（客户归别人，可能有好几个）；问项目时用 list_projects。",
  },
  "/follow-ups/plans": {
    名: "跟进计划",
    提示: "用户正在看跟进计划列表",
    工具: "get_my_plans",
    补: "**get_my_plans 只给「我的」**——问全团队的计划和任务，用 query_records（表=跟进计划 或 任务）。",
  },
  "/settings": { 名: "设置", 提示: "" },
};

/** 列表页上值得带过去的筛选条件。key 是地址栏参数名，值是给人看的说法 */
const 筛选说法: Record<string, string> = {
  status: "状态",
  followStatus: "跟进状态",
  decisionStatus: "决策状态",
  stage: "阶段",
  owner: "负责人",
  ownerId: "负责人",
  salesOwnerId: "销售负责人",
  channelOwnerId: "渠道负责人",
  grade: "档案分类",
  directOf: "直接推荐渠道编号",
  batch: "导入批次",
  pool: "公海",
  country: "国家",
  level: "客户等级",
  type: "跟进类型",
  customer: "客户编号",
  ownerName: "负责人",
  channel: "渠道",
  source: "来源",
  keyword: "关键词",
  q: "关键词",
  createdWithin: "建档时间",
  phase: "项目阶段",
  node: "项目进程",
  triState: "回收状态",
};

/** 地址栏里存的是人的 id、给人看要说人名的几个参数（不露数据库编号） */
const 人id参数 = new Set(["ownerId", "salesOwnerId", "channelOwnerId"]);

/**
 * 「这一页的数据先用 X 查」那一句。没登记工具的页面（设置、用量）不说。
 *
 * **指的是起点，不是唯一出路。** 原话是「问到这一页上的名字、记录、数字，
 * 先用它，别挑别的工具试」——在线索页那是对的（要挡的正是「拿 search_customers
 * 去查线索表」），可一刀切到数据页就成了死路：那一页指的是 query_metric，
 * 而它只给数不给名单，「新增的客户是谁」它天生答不了，后半句还不让换。
 * 所以现在写明「它答不了的就换」，范围（这一页说的那个）照旧要守。
 */
function 指路(p: 页): string {
  if (!p.工具) return "";
  return (
    `\n  这一页的数据先用 **${p.工具}** 查。${p.提醒 ?? ""}${p.补 ?? ""}` +
    `它答不了的（要具体是谁、要别的表、要排序），换一个合适的工具——但范围仍然是这一页说的这个。`
  );
}

/**
 * @param pathname 形如 /customers 或 /customers/abc123
 * @param params   地址栏参数
 * @param 详情名   详情页上这条记录叫什么（客户姓名等）。列表页传 null
 * @param 成员名   在职成员 id → 姓名。地址栏的负责人 id 靠它说成人名，查不到企业版写「已停用成员」、非企业版（表为空）不写这个条件，都不露数据库编号
 */
export function 认页面(pathname: string, params: URLSearchParams | null, 详情名?: string | null, 可见行?: readonly string[], b: BusinessConfig = DEFAULT_BUSINESS, 成员名?: Readonly<Record<string, string>>): 页面上下文 | null {
  // 企业版项目模式：/overview 在左栏和页头都叫「复盘」（定稿 -2 版，原来叫「看板」），这里跟着叫，用户看到的标签对得上
  const 命中 = pathname === "/overview" && b.projectMode && 一级[pathname] ? { ...一级[pathname], 名: "复盘", 提示: "用户正在看复盘页" } : 一级[pathname];
  if (命中) {
    const 条件: string[] = [];
    // 公海页的筛选另有一套叫法；渠道、批次在地址栏里是编号，只说有这个筛选、不露编号
    const 公海页 = pathname === "/pool";
    if (公海页) for (const [k, v] of new Map(params ?? [])) if (v.trim() && v !== "0" && !公海页不是筛选.has(k)) 条件.push(["keyword", "attr", "quick", "phase"].includes(k) ? `${公海筛选说法[k]} ${v}` : 公海筛选说法[k] ?? k.slice(0, 20));
    for (const [k, 说法] of 公海页 ? [] : Object.entries(筛选说法)) {
      const v = params?.get(k);
      if (v) {
        // 非企业版成员名表是空的：不写负责人这个条件，也不露编号；企业版查不到的是已停用 / 不在范围的人
        if (人id参数.has(k) && !(成员名 && Object.keys(成员名).length)) continue;
        const label = k === "grade" ? b.fields.grade : 说法;
        const value = k === "followStatus" || k === "decisionStatus" ? statusLabel(b, v) : k === "pool" && v === "1" ? "仅公海客户" : k === "triState" ? 三态显示名(v) : 人id参数.has(k) ? (成员名?.[v] ?? "已停用成员") : v;
        条件.push(`${label} ${value}`);
      }
    }
    // 手机号筛选（T-0805）：只说有这个筛选，号码不带；工具查的时候没有它，要 X³ 在回答里明说
    const 筛手机号 = !!params?.get("phone")?.trim();
    if (筛手机号) 条件.push("手机号");
    if (!命中.提示 && 条件.length === 0) return null; // 首页、设置这些：没什么可带的
    const 未带上 = pathname === "/customers" && 客户页有没带上(params ?? []);
    const 未带上说明 = 未带上 ? "。页面上还有一样筛选没带给你：回答里要明说没带上，不能把查到的说成当前页这批" : "";
    const 尾 = 条件.length ? `，筛了${条件.join("、")}` : "";
    const 手机号说明 = 筛手机号 ? "。页面上的手机号筛选没有带给你，工具查到的是没按它筛的范围：用到查询结果时，回答里必须明说「没有按你页面上的手机号筛选」，不要追问号码" : "";
    /*
      这一页上正列着的名字。**这是上下文里最值钱的一句**：有了它，
      「明杰哥在哪张表」不再是模型要猜的事——他就在这一页上，这一页就是渠道表。
      只在登记了 查一个 的页面带（带了也得有工具能按名字查才有用），最多 50 个。
    */
    const 名字 = 命中.查一个 ? (可见行 ?? []).slice(0, 50) : [];
    const 列着 = 名字.length
      ? `\n  这一页上现在列着：${名字.join("、")}。**这些名字都是${命中.名}表里的记录**，问到其中任何一个，直接用 ${命中.查一个!.工具}（${命中.查一个!.参数}=那个名字）查，不要去别的表找。`
      : "";
    return {
      名: 命中.名,
      标签: `${命中.名}${尾}`,
      提示: `${命中.提示 || `用户正在看${命中.名}`}${尾}${手机号说明}${未带上说明}。回答时必须使用这个范围；工具不能重现条件时说明限制，不能把全库结果当本页。${指路(命中)}${列着}`,
      ...(命中.查一个 ? { 范围: { 表: 命中.名, 工具: 命中.查一个.工具, 参数: 命中.查一个.参数, 名字, ...(pathname === "/customers" ? { 筛选: Object.fromEntries(客户页面筛选键.flatMap(k => params?.get(k) ? [[k, params.get(k)!]] : [])) } : {}), ...(未带上 ? { 未带上: true } : {}), ...(公海页 ? { 公海筛选: Object.fromEntries([...(params ?? [])].filter(([k, v]) => v.trim() && k !== "page" && k !== "pageSize")) } : {}) } } : {}),
    };
  }
  // 客户详情 /customers/xxx
  const m = /^\/customers\/([^/]+)$/.exec(pathname);
  if (m && 详情名)
    return {
      名: `客户 · ${详情名}`,
      标签: `客户 · ${详情名}`,
      提示:
        `用户正在看${详情名}的记录页。「他」「这位」指的就是${详情名}。` +
        // 名字里的号打了码：按名字查不到，给编号
        `\n  这一页的数据用 **get_customer** 查（参数 ${详情名.includes("****") ? `id="${m[1]}"` : `name="${详情名}"`}）。问到这位的情况先用它。`,
    };
  return null;
}
