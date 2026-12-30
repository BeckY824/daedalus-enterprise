/**
 * 麦麦答话带出处编号（T-1225）：工具返回里的客户、项目、沟通行给一个本次问答内的短记号（客1、项2、沟3，不用库里的 id），
 * 模型在名字后面写 [[客1]]；记号在流里抠掉不给人看，核过在本次表里的才收进「涉及客户」。做法照 playbook-prompt.ts 的 出处滤。
 * 名字打了码、别线只给名字的行不给记号。只改给模型看的那份拷贝，原结果不动
 */
import { 收提到的 } from "./list-customers";
import type { 提到的客户 } from "./run";

type 行 = Record<string, unknown>;

const 记号 = /\[\[\s*[客项沟]\s*\d+(?:\s*[、,，]\s*[客项沟]?\s*\d+)*\s*\]\]/g;
/** 流尾上可能是半截记号的：先扣着；到头了还只是半截、又已经写出两个方括号的，丢掉 */
const 可能半截 = /\[(?:\[(?:\s*[客项沟][客项沟\d\s、,，]*\]?)?)?$/;
const 丢掉半截 = /\[\[(?:\s*[客项沟][客项沟\d\s、,，]*\]?)?$/;

const 裸名 = (名: string) => 名.replace(/（同名第\s*\d+\s*位）$/, "");
const 字 = (v: unknown) => (typeof v === "string" ? v : "");

/** 这一行是哪位客户、叫什么；认不出、看不到、打了码的回 null。可带姓名 = 这一行的「姓名 / name」就是客户名 */
function 认客户行(o: 行, 工具: string, 组: string, 可带姓名: boolean): 提到的客户 | null {
  if (o.说明 !== undefined) return null; // 别线只给名字的行
  let id = 字(o.customerId); // 有的行挂的是不可枚举属性（记客户），直接读得到
  const 找人 = 组 === "客户" && typeof o.负责人 === "string";
  if (!id && (找人 || 组 === "customers" || (工具 === "get_customer" && typeof o.profile === "string"))) id = 字(o.id);
  const name = 字(o.客户) || 字(o.所属客户) || 字(o.属于) || (可带姓名 || 找人 || 组 === "新建的客户" ? 字(o.姓名) || 字(o.name) : "");
  if (!id || !name.trim() || /[*＊]|对你不可见/.test(name)) return null;
  const owner = 字(o.负责人) === "公海" ? "" : 字(o.负责人) || 字(o.owner);
  const lastFollowAt = 字(o.lastFollowAt);
  return { id, name, followStatus: 字(o.跟进状态) || 字(o.followStatus), ...(owner ? { owner } : {}), ...(lastFollowAt ? { lastFollowAt } : {}) };
}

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
  const 抠 = (s: string) => s.replace(记号, "").replace(丢掉半截, "");

  return {
    /** 回给模型看的那份：认得出客户的行前面加「记号」 */
    标(data: unknown, 工具: string, args: 行): unknown {
      if (工具.startsWith("propose_")) return data;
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
        return { 记号: 给号(类, 类 === "客" ? 客.id : 客.id + JSON.stringify(o), 客), ...出 };
      };
      return 走(data, "");
    },
    /** 接在出处滤后面：推给人之前抠掉记号。每生成一遍回答用一个 */
    滤(推: (s: string) => void) {
      let 扣着 = "";
      let 全 = "";
      return {
        推入(t: string) {
          全 += t;
          const s = (扣着 + t).replace(记号, "");
          const 切 = s.search(可能半截);
          扣着 = 切 < 0 ? "" : s.slice(切);
          const 放 = 切 < 0 ? s : s.slice(0, 切);
          if (放) 推(放);
        },
        /** 传整段回答（带记号的），记下用了哪些号，回抠干净的 */
        收尾(整段: string): string {
          const 尾 = 扣着.replace(丢掉半截, "");
          扣着 = "";
          if (尾) 推(尾);
          用号 = [...(整段 || 全).matchAll(记号)].flatMap((m) => {
            let 类 = "";
            return [...m[0].matchAll(/([客项沟])?\s*(\d+)/g)].map((x) => (类 = x[1] ?? 类) + x[2]);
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
