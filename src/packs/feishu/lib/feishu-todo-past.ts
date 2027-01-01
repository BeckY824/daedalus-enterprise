/** T-1394：飞书点「记下这条待办」时日子已经过了（按北京日期）：不写，说清没记，给客户页链接去新建 */
import { beijingDay } from "@/lib/business-clock";
import { 完整链接 } from "@/packs/feishu/lib/feishu-push";

export const 日子过了话 = "待办的日子已经过了，这条待办没有记；要记请到客户页新建";

export const 日子已过 = (plannedAt: unknown, 现在: number): boolean =>
  typeof plannedAt === "string" && !Number.isNaN(Date.parse(plannedAt)) && beijingDay(new Date(plannedAt)) < beijingDay(new Date(现在));

/** 提示里有这句话才加按钮；没配对外地址就只有话 */
export function 过期钮(话: string, 客户id: string | null | undefined) {
  const 链 = 话.includes(日子过了话) && 客户id ? 完整链接(`/customers/${客户id}`) : null;
  return 链 ? [{ tag: "button", type: "default", text: { tag: "plain_text", content: "去客户页" }, behaviors: [{ type: "open_url", default_url: 链 }] }] : [];
}

/* T-1471：直接发话带过去日子的待办。出卡时日子被清掉、原日子记在 过期日 上：不给记、不写，照实说 */
export const 过去也拟 = "【员工明说要记待办或提醒、给的日子已经过了的，也照原日子调用 propose_plan（不改到以后），系统会说明这条没记；只是在讲以前发生过的事不算。】\n";
export const 不会记话 = "日子已经过了，这条不会记";

export const 过期的 = (卡: object): boolean => {
  const c = 卡 as { kind?: unknown; plannedAt?: unknown; 过期日?: unknown };
  return c.kind === "add_plan" && !c.plannedAt && typeof c.过期日 === "string";
};
export const 能记数 = (卡们: { kind: string }[]): number => 卡们.filter((c) => c.kind === "add_plan" && !过期的(c)).length;
/** 发不出卡、退回文字回执时跟的那句 */
export const 过期句 = (卡们: object[], 写了: boolean): string => (卡们.some(过期的) ? `。${写了 ? 日子过了话 : `待办的${不会记话}`}` : "");

/** 同上，接在本来以句号收尾的回执后面 */
export const 接过期句 = (话: string, 卡们: object[]): string => { const 句 = 过期句(卡们, false); return 句 ? 话.replace(/。$/u, "") + 句 : 话; };

/** 卡上过期待办那行的括号话：写入前「不会记」，写完「没有记」 */
export const 过期行话 = (写完: boolean): string => (写完 ? "（日子已经过了，没有记）" : `（${不会记话}）`);
/** 卡上只列前几条：过期的没列到，照实说还有几条 */
export const 过期没列话 = (项们: { plannedAt: string; 过期日?: string }[], 列了: number, 写完: boolean): string => {
  const n = 项们.slice(列了).filter((x) => !x.plannedAt && x.过期日).length;
  return n ? `另有 ${n} 条日子已过、${写完 ? "没有记" : "不会记"}` : "";
};

/** 写完的卡：哪条没记待办行已经说了，这里只给去客户页的钮；没配对外地址给不出钮，用一句话代替 */
export function 挂过期话<T extends { body?: unknown }>(卡: T, 待办卡: object[]): T {
  const 过 = 待办卡.find(过期的) as { customerId?: string } | undefined;
  if (!过) return 卡;
  const 钮 = 过期钮(日子过了话, 过.customerId);
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [...(body.elements ?? []), ...(钮.length ? 钮 : [{ tag: "div", text: { tag: "plain_text", content: "要记请到客户页新建" } }])] } };
}

/** 卡片最上面加一行提示（日子已过的带按钮） */
export const 加提示 = (卡: Record<string, unknown>, 话原: string, 客户id?: string | null): Record<string, unknown> => {
  const 话 = 话原.length > 200 ? `${话原.slice(0, 200)}…` : 话原;
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [{ tag: "div", text: { tag: "plain_text", text_size: "notation", content: 话 } }, ...过期钮(话原, 客户id), ...(body.elements ?? [])] } };
};
