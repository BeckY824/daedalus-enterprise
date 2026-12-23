/**
 * 离职交接「平均移交」（E-805，Even 12-03）：把一位离职成员名下的客户平均分给多位接手人。纯函数，浏览器（预览）和服务端（真发起）共用一份，两边分得一样。
 * 规则（总控定）：单位是客户（客户连同离职者负责的项目一起走，同「全部交给」）；每人分到的客户数最多差 1；
 * 先按客户级别从高到低排（S > A > B > C > 没填），再按接手人顺序轮流发，让每人拿到的高级别客户也均匀；同级保持传入的顺序（= 列表现在的顺序）
 */
import { 级别星数 } from "./level-stars";

export type 待分客户 = { id: string; 级别?: string | null };

/** 级别的高低权重：S=4 … C=1，没填 / 认不出 = 0 */
export function 级别权重(v: string | null | undefined): number {
  return v && Object.hasOwn(级别星数, v) ? 级别星数[v as keyof typeof 级别星数] : 0;
}

/** 轮流发：返回「接手人 id → 分到的客户 id（按发的顺序）」，接手人顺序照传入的；接手人为空返回空表 */
export function 平均分配(客户们: readonly 待分客户[], 接手们: readonly string[]): Map<string, string[]> {
  const 结果 = new Map<string, string[]>(接手们.map((id) => [id, []]));
  if (!接手们.length) return 结果;
  // Array.prototype.sort 稳定：同级保持传入顺序
  const 排 = [...客户们].sort((a, b) => 级别权重(b.级别) - 级别权重(a.级别));
  排.forEach((c, i) => 结果.get(接手们[i % 接手们.length])!.push(c.id));
  return 结果;
}

/**
 * 平均移交这次是不是走整包「全部交给」（线索、渠道、挂在别人客户上的项目和待办一起走）；不是 = 只发客户那一种，这些留下。
 * 只勾 1 位、没有单独指定的、没筛选、名下没有别的离职交接在等，四样都满足才走整包。弹框说明和服务端真发起都用这一份（T-0877：原来各判各的，说反了）
 */
export function 平均走整包(x: { 接手数: number; 单独指定数: number; 筛着: boolean; 在等笔数: number }): boolean {
  return x.接手数 === 1 && x.单独指定数 === 0 && !x.筛着 && x.在等笔数 === 0;
}

/**
 * 带冷却的平均分配（E-926）：冷却 = 客户 id → 对这位客户还在冷却的接手人们。逐位客户（先按级别从高到低）发给「没在冷却、此刻分到最少」的接手人，
 * 同数取传入顺序靠前的；没人冷却时和 平均分配 的轮流发结果一样。谁都接不了的客户进 单列（不分给任何人，提示「需单独交接」）
 */
export function 平均分配带冷却(客户们: readonly 待分客户[], 接手们: readonly string[], 冷却: ReadonlyMap<string, ReadonlySet<string>>): { 分: Map<string, string[]>; 单列: string[] } {
  const 分 = new Map<string, string[]>(接手们.map((id) => [id, []]));
  const 单列: string[] = [];
  const 排 = [...客户们].sort((a, b) => 级别权重(b.级别) - 级别权重(a.级别));
  for (const c of 排) {
    const 冷 = 冷却.get(c.id);
    let 选: string | null = null;
    for (const to of 接手们) {
      if (冷?.has(to)) continue;
      if (选 === null || 分.get(to)!.length < 分.get(选)!.length) 选 = to;
    }
    if (选 === null) 单列.push(c.id);
    else 分.get(选)!.push(c.id);
  }
  return { 分, 单列 };
}

/** 平均移交弹框里的那段说明：走整包（平均走整包）和只交客户两种，写的要和服务端做的一样（T-0877） */
export function 平均说明(x: {
  客户叫: string; 接手名: readonly string[]; 整包: boolean; /** 参与平均的客户数 */ 参与: number; 单独指定: number; 单列: number;
  项目模式: boolean; 筛着: boolean; /** 筛了的时候哪些这次不动 */ 不动话: string; /** 名下客户以外的：线索、渠道、挂在别人客户上的项目和待办 */ 客户以外: string;
}): string {
  const { 客户叫, 接手名: [首名], 客户以外 } = x;
  const 数 = x.接手名.length;
  if (数 === 0) return "至少勾 1 位接手人。" + (x.单独指定 > 0 ? ` 已单独指定接手人的 ${x.单独指定} 条不动。` : "");
  const 段 = [
    x.整包 ? `只勾了 1 位接手人，等同「全部交给」${首名}${客户以外 ? `，${客户以外}也一起走` : ""}。`
      : 数 === 1 ? `只勾了 1 位接手人，${x.参与} 位${客户叫}都交给「${首名}」。`
      : `${x.参与} 位${客户叫}按级别从高到低轮流发给 ${数} 位成员，每人最多相差 1 位；${x.项目模式 ? "TA 负责的项目跟着客户走；" : ""}每位接手人各收到一笔，确认后才转过去。`,
    x.单独指定 > 0 && `已单独指定接手人的 ${x.单独指定} 条不动。`,
    x.单列 > 0 && (x.整包
      ? `其中 ${x.单列} 位${客户叫}「${首名}」还在公海转回冷却期内，这样交会整笔被拦：先给这几位单独选别的接手人，或换一位。`
      : `其中 ${x.单列} 位${客户叫}谁都接不了（接手人都在公海转回冷却期内），不会发起，需单独交接。`),
    x.筛着 ? x.不动话 && `${x.不动话}。`
      : !x.整包 && 客户以外 && `另有 ${客户以外}不在平均移交里，仍留在 TA 名下，之后可用「全部交给」或逐条交。`,
  ];
  return 段.filter(Boolean).join(" ");
}
