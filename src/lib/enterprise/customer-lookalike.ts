/**
 * 重名 / 很像的客户（T-0392）：首页 AI 确认卡给「另外几位」做候选、写入前服务端再核一次「换的这位还在候选里」。
 * 走调用人带范围的 prisma：看不见的客户查不出来（候选必须过可见范围）。
 * 很像 = 规整后名字一样，或一个名字整个包含在另一个里（至少 2 个字）。
 */
import { prisma } from "@/lib/prisma";
import { 规整键 } from "@/lib/agent/direct-write";

export const 候选最多 = 5;
const 最短 = 2;

export function 名字很像(甲: string, 乙: string): boolean {
  const a = 规整键(甲);
  const b = 规整键(乙);
  if (!a || !b) return false;
  if (a === b) return true;
  const [短, 长] = a.length <= b.length ? [a, b] : [b, a];
  return [...短].length >= 最短 && 长.includes(短);
}

const 精上限 = 300;
const 子串上限 = 100;

/** 本名里连续的一段（至少 2 个字、短于整名），长的在前，最多 100 段：用来「整名等于它」地找（上海星河贸易 → 星河贸易），走相等不走全表模糊 */
function 各段(名们: string[]): string[] {
  const 出 = new Set<string>();
  for (const 名 of 名们) {
    const 字 = [...名];
    for (let 长 = 字.length - 1; 长 >= 最短; 长--) for (let 起 = 0; 起 + 长 <= 字.length; 起++) 出.add(字.slice(起, 起 + 长).join(""));
  }
  return [...出].sort((x, y) => [...y].length - [...x].length).slice(0, 子串上限);
}

/**
 * 除了这位之外、我看得见的重名 / 很像的客户 id（最多 5 位）。
 * 先精查一次（同名、整名 contains 含只差空格的写法、头尾两字都含、本名里的一段整名相等），能写的不够 5 位再用前两字粗筛补；
 * 精查 / 粗筛满 300 条就改成只看不在公海的、同名另查（公海同名成百也挤不掉自己名下的）；排序：我能写的在前、公海的在后，各自同名在前、再按建档先后。
 * 做不到（不加全表扫）：库里名字带空格、且前两字相同的客户超过 300 位、空格又落在头尾两字里的，粗筛可能漏；本名是库里某名字的一段时，库里那个名字不能带空格。
 * 这位自己看不见 / 不在 = 空
 */
export async function 像的客户们(客户id: string): Promise<string[]> {
  const 本 = await prisma.customer.findUnique({ where: { id: 客户id }, select: { name: true } });
  if (!本) return [];
  const 键 = 规整键(本.name);
  if (!键) return [];
  const 选 = { id: true, name: true, createdAt: true } as const;
  const 字们 = [...键];
  const 原 = 本.name.trim();
  const 收空 = 本.name.normalize("NFKC").replace(/[\s\u00a0\u3000\u200b-\u200d\ufeff]+/g, " ").trim();
  const 名变体 = [...new Set([本.name, 原, 收空, 收空.replace(/ /g, ""), 键])].filter(Boolean);
  type 行 = { id: string; name: string; createdAt: Date; pool: { customerId: string } | null };
  const 选带池 = { ...选, pool: { select: { customerId: true } } } as const;
  // 池：false = 只看不在公海的、true = 只看公海的、null = 两边一起查（一次扫描，结果里带「在不在公海」）
  const 查 = (where: object, 池: boolean | null, take: number): Promise<行[]> =>
    prisma.customer.findMany({ where: { id: { not: 客户id }, ...(池 === null ? {} : { pool: 池 ? { isNot: null } : null }), ...where }, select: 选带池, orderBy: { createdAt: "asc" }, take });
  const 头 = 字们.slice(0, 最短).join("");
  const 尾 = 字们.length >= 最短 * 2 ? 字们.slice(-最短).join("") : "";
  const 段们 = 各段([原, 键]);
  // 名变体最多 5 个（上面 Set 里 5 项）、段们最多 100 个，都有上限。
  // 同名：固定 5 槽的 in（不足的用第 1 个补，等价；保持单索引 in 查询，8.6 万客户量下比 OR 快）；段们：有界 OR 相等
  const 名 = (i: number) => 名变体[i] ?? 名变体[0];
  const 同名条 = { name: { in: [名(0), 名(1), 名(2), 名(3), 名(4)] } };
  const 名等 = (ws: string[]) => ({ OR: ws.map((w) => ({ name: w })) });
  const 精条 = [
    同名条,
    ...名变体.filter((w) => [...w].length >= 最短).map((w) => ({ name: { contains: w } })),
    ...(尾 ? [{ AND: [{ name: { contains: 头 } }, { name: { contains: 尾 } }] }] : []),
    ...(段们.length ? [名等(段们)] : []),
  ];
  const 写 = new Map<string, 行>();
  const 池 = new Map<string, 行>();
  const 收 = (行们: 行[]) => { for (const r of 行们) if (名字很像(本.name, r.name)) (r.pool ? 池 : 写).set(r.id, r); };
  // 先两边一起精查一次（同名 + 整名包含 + 头尾两字都含 + 本名里的一段）。满 300 条 = 可能被挤掉：
  // 改成不在公海的 / 在公海的各查一次，且各自再单独补查同名最多 5 位（公海同名成百也挤不掉自己名下的）
  const 精 = await 查({ OR: 精条 }, null, 精上限);
  收(精);
  if (精.length >= 精上限) {
    收(await 查(同名条, false, 候选最多));
    收(await 查({ OR: 精条 }, false, 精上限));
    if (写.size < 候选最多) {
      收(await 查(同名条, true, 候选最多));
      收(await 查({ OR: 精条 }, true, 精上限));
    }
  }
  // 能写的不够 5 位：前两字粗筛补（同样满 300 条就改成只看不在公海的）
  if (写.size < 候选最多 && 头) {
    const 粗 = await 查({ name: { contains: 头 } }, null, 精上限);
    收(粗);
    if (粗.length >= 精上限 && 写.size < 候选最多) 收(await 查({ name: { contains: 头 } }, false, 精上限));
  }
  const 带 = (m: Map<string, 行>, 公海: boolean) => [...m.values()].map((r) => ({ ...r, 公海, 同: 规整键(r.name) === 键 ? 0 : 1 }));
  const 全 = [...带(写, false), ...带(池, true)];
  全.sort((x, y) => Number(x.公海) - Number(y.公海) || x.同 - y.同 || x.createdAt.getTime() - y.createdAt.getTime());
  return 全.slice(0, 候选最多).map((r) => r.id);
}

/** 换人写入前再核一次：换的这位必须还在最初那位的候选里（走调用人范围，看不见的不在）。返回 null = 可以；否则一句原因 */
export async function 换人核对(最初: unknown, 现在: string): Promise<string | null> {
  if (typeof 最初 !== "string" || !最初 || 最初 === 现在) return null;
  const 候选 = await 像的客户们(最初).catch(() => [] as string[]);
  return 候选.includes(现在) ? null : "换的这位已不在候选里（可能被改名、转走或删除）：请重新问一次再确认";
}
