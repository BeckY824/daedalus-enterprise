/**
 * 麦麦答话带出处编号（T-1225）：工具返回里的客户、项目、沟通行给一个本次问答内的短记号（客1、项2、沟3，不用库里的 id），
 * 模型在名字后面写 [[客1]]；记号在流里抠掉不给人看，核过在本次表里的才收进「涉及客户」。做法照 playbook-prompt.ts 的 出处滤。
 * 名字打了码、别线只给名字的行不给记号。只改给模型看的那份拷贝，原结果不动
 */
import { 收提到的 } from "./list-customers";
import type { 提到的客户 } from "./run";

type 行 = Record<string, unknown>;

/** 一个号：客1；「客户1」也认。括号放宽到模型常写错的几种（单层、圆括号、方头、中文方括号），类字加数字才算，正文里别的括号不动 */
const 号 = String.raw`[客项沟](?:户|目|通)?\s*\d+`;
const 隔 = String.raw`\s*(?:[、,，~\-–到至]|[\]］】)）]{1,2}\s*[\[［【(（]{1,2})?\s*`;
const 身 = String.raw`[\[［【(（]{1,2}\s*(?:记号[:：]?\s*)?${号}(?:${隔}(?:${号}|(?<=[、,，~\-–到至]\s*)\d+))*\s*`;
const 右 = String.raw`[\]］】)）]`;
const 记号 = new RegExp(`${身}${右}{1,2}`, "g");
/** 逐字流用：刚好停在末尾的先不动，后面可能还有一个右括号 */
const 写完的 = new RegExp(`${身}(?:${右}{2}|${右}(?!${右}|$))`, "g");
const 里头 = String.raw`[客户项目沟通\d\s、,，~\-–到至\]］】)）\[［【(（]`;
/** 流尾上可能是半截记号的：先扣着；到头了还只是半截、又看得出是记号的，丢掉 */
const 可能半截 = new RegExp(String.raw`[\[［【(（]{1,2}\s*(?:记(?:号[:：]?)?\s*)?(?:[客项沟]${里头}*)?$`);
const 丢掉半截 = new RegExp(String.raw`(?:[\[［【]{2}\s*(?:记号[:：]?\s*)?(?:[客项沟]${里头}*)?|[\[［【(（]{1,2}\s*[客项沟]\d${里头}*)$`);
/** 双层方括号，或「客1」这种正文里没人会写的短写：一定是记号 */
const 准是 = (m: string) => /^[\[［【]{2}/.test(m) || !/[客项沟](?:户|目|通|\s)/.test(m);
const 双层方 = /^[\[［]{2}/;
/** 模型给的参数里也可能带记号（提议卡点确认会写进库）：进工具前去掉。只去双层方括号，「样例（项目2）」是人家的字 */
const 去深 = (v: unknown): unknown =>
  typeof v === "string" ? v.replace(记号, (m) => (双层方.test(m) ? "" : m)) : Array.isArray(v) ? v.map(去深) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, 去深(x)])) : v;

/** 别线公海、只给了名字的行：查询工具自己登记，这里不给记号（行上没有别的特征可认） */
const 只给名的 = new WeakSet<object>();
export const 记只给名 = <T extends object>(o: T, 是: boolean): T => (是 && 只给名的.add(o), o);

const 裸名 = (名: string) => 名.replace(/（同名第\s*\d+\s*位）$/, "");
const 字 = (v: unknown) => (typeof v === "string" ? v : "");

/** 这一行是哪位客户、叫什么；认不出、看不到、打了码的回 null。可带姓名 = 这一行的「姓名 / name」就是客户名 */
function 认客户行(o: 行, 工具: string, 组: string, 可带姓名: boolean): 提到的客户 | null {
  if (o.说明 !== undefined || 只给名的.has(o)) return null; // 别线只给名字的行
  let id = 字(o.customerId); // 有的行挂的是不可枚举属性（记客户），直接读得到
  const 找人 = 组 === "客户" && typeof o.负责人 === "string";
  if (!id && (找人 || 组 === "customers" || (工具 === "get_customer" && typeof o.profile === "string"))) id = 字(o.id);
  const name = 字(o.客户) || 字(o.所属客户) || 字(o.属于) || (可带姓名 || 找人 || 组 === "新建的客户" || 组 === "跟过的人" ? 字(o.姓名) || 字(o.name) : "");
  if (!id || !name.trim() || /[*＊]|对你不可见/.test(name)) return null;
  const owner = 字(o.负责人) === "公海" ? "" : 字(o.负责人) || 字(o.owner);
  const lastFollowAt = 字(o.lastFollowAt);
  return { id, name, followStatus: 字(o.跟进状态) || 字(o.followStatus), ...(owner ? { owner } : {}), ...(lastFollowAt ? { lastFollowAt } : {}) };
}

/** 一个记号字段最多占几个字："记号":"客123", */
const 每个最长 = 14;

export function 新引() {
  const 号表 = new Map<string, 提到的客户>(); // 记号 → 客户
  const 发过 = new Map<string, string>(); // 哪一行 → 记号
  const 计数 = { 客: 0, 项: 0, 沟: 0 };
  let 用号: string[] = []; // 最近一次回答里写的记号（重答按最后一次算）

  const 给号 = (类: keyof typeof 计数, 键: string, 客: 提到的客户) => {
    let 号 = 发过.get(类 + 键);
    if (!号) {
      号 = `${类}${++计数[类]}`;
      发过.set(类 + 键, 号);
      号表.set(号, 客);
    }
    return 号;
  };
  /** 「（客户 3）」多半是人话里的数；前面紧挨着的正是 3 号那位的名字，才是记号 */
  const 该去 = (m: string, 前: string) => {
    if (准是(m)) return true;
    const [, 类, 数] = /([客项沟])(?:户|目|通)?\s*(\d+)/.exec(m) ?? [];
    const 名 = 号表.get(类 + 数)?.name;
    return !!名 && [名, 裸名(名)].some((x) => 前.trimEnd().endsWith(x));
  };
  /** 前文 = 这段之前已经给出去的字（逐字流用） */
  const 去记号 = (s: string, 式: RegExp, 前文 = "") => s.replace(式, (m, 位: number) => (该去(m, 前文 + s.slice(0, 位)) ? "" : m));
  const 抠 = (s: string, 前文 = "") => 去记号(s, 记号, 前文).replace(丢掉半截, "");
  return {
    /** 整段抠干净（打算那一句用） */
    抠: (s: string) => 抠(s),
    /** 模型给的参数进工具前去掉记号 */
    去: (args: 行) => 去深(args) as 行,
    /** 换成固定话时：上一版答话用的号作废 */
    清() {
      用号 = [];
    },
    /** 回给模型看的那份：认得出客户的行前面加「记号」。给了上限就只在放得下时加，不把后面的行挤掉 */
    标(data: unknown, 工具: string, args: 行, 上限 = Infinity): unknown {
      if (工具.startsWith("propose_")) return data;
      let 余 = 上限 === Infinity ? Infinity : 上限 - (JSON.stringify(data) ?? "").length;
      const 表 = 字(args.表);
      const 类 = 工具 === "list_projects" || 表 === "项目" ? "项" : 工具 === "search_followups" || 表 === "跟进记录" ? "沟" : "客";
      const 可带姓名 = ["search_customers", "search_followups", "get_watchlist", "get_my_plans", "get_customer"].includes(工具) || 表 === "客户" || 表 === "公海";
      const 走 = (v: unknown, 组: string): unknown => {
        if (Array.isArray(v)) return v.map((x) => 走(x, 组));
        if (!v || typeof v !== "object" || "toJSON" in v) return v;
        const o = v as 行;
        // find_person 的 结果: [{ 表, 记录 }]：组名取「表」
        const 出 = Object.fromEntries(Object.entries(o).map(([k, x]) => [k, 走(x, k === "记录" ? 字(o.表) : k)]));
        const 客 = 认客户行(o, 工具, 组, 可带姓名);
        if (!客) return 出;
        if (余 < 每个最长) return 出;
        const 记 = 给号(类, 类 === "客" ? 客.id : 客.id + JSON.stringify(o), 客);
        余 -= `"记号":"${记}",`.length;
        return { 记号: 记, ...出 };
      };
      return 走(data, "");
    },
    /** 接在出处滤后面：推给人之前抠掉记号。每生成一遍回答用一个 */
    滤(推: (s: string) => void) {
      let 扣着 = "";
      let 全 = "";
      let 给了 = ""; // 已经推给人的末尾一截，认名字用
      const 放出 = (t: string) => {
        给了 = (给了 + t).slice(-200);
        推(t);
      };
      return {
        推入(t: string) {
          全 += t;
          const s = 去记号(扣着 + t, 写完的, 给了);
          const 切 = s.search(可能半截);
          扣着 = 切 < 0 ? "" : s.slice(切);
          const 放 = 切 < 0 ? s : s.slice(0, 切);
          if (放) 放出(放);
        },
        /** 传整段回答（带记号的），记下用了哪些号，回抠干净的 */
        收尾(整段: string): string {
          const 尾 = 抠(扣着, 给了);
          扣着 = "";
          if (尾) 放出(尾);
          const 原 = 整段 || 全;
          用号 = [...原.matchAll(记号)].filter((m) => 该去(m[0], 原.slice(0, m.index))).flatMap((m) => {
            let 类 = "";
            return [...m[0].matchAll(/([客项沟])?(?:户|目|通)?\s*(\d+)/g)].map((x) => (类 = x[1] ?? 类) + x[2]);
          });
          return 抠(整段);
        },
      };
    },
    /** 回答里带了、表里也有的那几位（表里没有的号直接不算） */
    用到(): 提到的客户[] {
      return 用号.flatMap((号) => 号表.get(号) ?? []);
    },
    /**
     * 收「涉及客户」：带记号的按 id 直接收；没带记号的照旧按名字找。
     * 和带记号那位同一个裸名的别的候选，不再按裸名收进来
     */
    收(收: Map<string, 提到的客户>, 候选: Map<string, 提到的客户>, 回答: string): void {
      const 带号 = this.用到();
      for (const r of 带号) if (收.size < 5 && !收.has(r.id)) 收.set(r.id, 候选.get(r.id) ?? r);
      const 号们 = new Set(带号.map((r) => r.id));
      const 名们 = new Set(带号.map((r) => 裸名(r.name)));
      收提到的(收, [...候选.values()].filter((r) => 号们.has(r.id) || !名们.has(r.name)), 回答);
    },
  };
}
