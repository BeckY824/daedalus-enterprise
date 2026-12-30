/**
 * 首页「可能性」（T-1691）：平时想不到的几条，第一版不调模型，全是规则。纯函数，吃读好的数，时钟由调用方传。
 * 取数只许给看得到的范围；只给本人看（切换视图时调用方整个不取）。
 */

/** 阈值都在这里 */
export const 想法规则 = {
  每次最多: 3,
  连续同方式次数: 3,
  报价静默天数: 14,
  同类最少单数: 3,
  面谈方式: ["线下拜访", "上门拜访", "客户来访", "展会面聊"] as readonly string[],
};

export const 想法类别 = ["见面", "报价", "换思路"] as const;
export type 想法类 = (typeof 想法类别)[number];
/** 键 = 类 + 哪一件，「当周不再出」认它 */
export type 想法 = { 键: string; 类: 想法类; 标题: string; 依据: string; 打法?: string };

/** 浏览器送回来的键只认这几类开头、后面是编号 */
export const 是想法键 = (k: unknown): k is string => typeof k === "string" && /^(见面|报价|换思路):[\w-]{1,40}$/.test(k);

export type 想法料 = {
  /** 本人名下在推项目（不含公海、有结局的）。节点停自 = 进当前节点的时间 */
  跟进: { id: string; 名: string; 阶段: string; 节点停自: Date; 沟通们: { 方式: string | null; at: Date }[] }[];
  /** 审过的教练 / 行业打法 */
  打法们: { 层: "行业" | "教练"; 阶段: string | null; 标题: string; 怎么说: string }[];
  /** 本人名下报过价的在推商机；同类 = 本人看得到的同类成交单金额（同币种） */
  报价: { id: string; 名: string; 报价于: Date; 最后沟通: Date | null; 看得到金额: boolean; 币种: string; 同类: number[] }[];
  /** 本人没做完的计划；日 = 北京日历日 YYYY-MM-DD */
  见面: { id: string; 日: string; 方式: string; 客户: string; 联系人们: { 姓名: string; 生日?: string | null; 爱好?: string | null; 备注?: string | null }[] }[];
};

const 天 = 86_400_000;
const 时差 = 8 * 3_600_000;
export const 北京日 = (d: Date): string => new Date(d.getTime() + 时差).toISOString().slice(0, 10);
/** 这一周的周一（北京时间） */
export function 周标识(d: Date): string {
  const 当地 = new Date(d.getTime() + 时差);
  return new Date(当地.getTime() - ((当地.getUTCDay() + 6) % 7) * 天).toISOString().slice(0, 10);
}
const 过了几天 = (从: Date, 现在: Date) => Math.floor((现在.getTime() - 从.getTime()) / 天);

/** 存 UserPref 的那一份（不加表）。看过 = 键 → 看过的那一周 */
export type 想法偏好 = { 关: 想法类[]; 看过: Record<string, string> };

export function 读想法偏好(文: string | null | undefined): 想法偏好 {
  try {
    const v = JSON.parse(文 ?? "") as Partial<想法偏好> | null;
    const 看过 = v?.看过 && typeof v.看过 === "object" ? Object.entries(v.看过).filter(([, 周]) => typeof 周 === "string") : [];
    return { 关: 想法类别.filter((k) => Array.isArray(v?.关) && v.关.includes(k)), 看过: Object.fromEntries(看过) };
  } catch {
    return { 关: [], 看过: {} };
  }
}

/** 看过、点了「知道了」都记这里；往周的顺手丢掉，不越存越大 */
export function 记看过(偏好: 想法偏好, 键们: readonly string[], 现在: Date): 想法偏好 {
  const 周 = 周标识(现在);
  const 本周 = Object.entries(偏好.看过).filter(([, w]) => w === 周);
  return { 关: 偏好.关, 看过: Object.fromEntries([...本周, ...键们.map((k) => [k, 周])]) };
}

export function 开关类别(偏好: 想法偏好, 类: 想法类, 开: boolean): 想法偏好 {
  return { ...偏好, 关: 想法类别.filter((k) => (k === 类 ? !开 : 偏好.关.includes(k))) };
}

function 见面想法(料: 想法料, 现在: Date): 想法[] {
  const 今 = 北京日(现在), 明 = 北京日(new Date(现在.getTime() + 天));
  return 料.见面.flatMap((p) => {
    if ((p.日 !== 今 && p.日 !== 明) || !想法规则.面谈方式.includes(p.方式)) return [];
    // 只摘已填的，不推断
    const 人们 = p.联系人们.flatMap((c) => {
      const 项 = ([["生日", c.生日], ["爱好", c.爱好], ["备注", c.备注]] as const).flatMap(([名, v]) => (v?.trim() ? [`${名} ${v.trim()}`] : []));
      return 项.length ? [`${c.姓名}：${项.join("；")}`] : [];
    });
    if (!人们.length) return [];
    return [{ 键: `见面:${p.id}`, 类: "见面" as const, 标题: `见面前看一眼：${p.客户}`, 依据: `${p.日 === 今 ? "今天" : "明天"}${p.方式}。${人们.join("。")}` }];
  });
}

function 报价想法(料: 想法料, 现在: Date): 想法[] {
  return 料.报价.flatMap((q) => {
    const 起 = q.最后沟通 && q.最后沟通 > q.报价于 ? q.最后沟通 : q.报价于;
    const 静 = 过了几天(起, 现在);
    if (!q.看得到金额 || 静 <= 想法规则.报价静默天数 || q.同类.length < 想法规则.同类最少单数) return [];
    const 数 = (n: number) => n.toLocaleString("en-US");
    return [{ 键: `报价:${q.id}`, 类: "报价" as const, 标题: `报价怎么调：${q.名}`, 依据: `报价后 ${静} 天没有新沟通；你看得到的同类成交 ${q.同类.length} 单，${q.币种} ${数(Math.min(...q.同类))}–${数(Math.max(...q.同类))}` }];
  });
}

function 换思路想法(料: 想法料, 现在: Date): 想法[] {
  const n = 想法规则.连续同方式次数;
  return 料.跟进.flatMap((p) => {
    const 近 = [...p.沟通们].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, n);
    const 方式 = 近[0]?.方式;
    // 这几次都在进当前节点之后，才算「节点没动」
    if (近.length < n || !方式 || 近.some((c) => c.方式 !== 方式 || c.at < p.节点停自)) return [];
    const 对上 = 料.打法们.filter((x) => x.阶段 === p.阶段);
    const 打 = 对上.find((x) => x.层 === "教练") ?? 对上[0];
    return [{ 键: `换思路:${p.id}`, 类: "换思路" as const, 标题: `换个思路跟：${p.名}`, 依据: `最近 ${n} 次都是${方式}，「${p.阶段}」这一步停了 ${过了几天(p.节点停自, 现在)} 天`, ...(打 ? { 打法: `${打.标题}：${打.怎么说}` } : {}) }];
  });
}

/** 出哪几条：关掉的类、本周看过的先去掉，再按 见面（有时间）→ 报价 → 换思路 取前几条 */
export function 出想法(料: 想法料, 偏好: 想法偏好, 现在: Date): 想法[] {
  const 周 = 周标识(现在);
  return [...见面想法(料, 现在), ...报价想法(料, 现在), ...换思路想法(料, 现在)]
    .filter((x) => !偏好.关.includes(x.类) && 偏好.看过[x.键] !== 周)
    .slice(0, 想法规则.每次最多);
}
