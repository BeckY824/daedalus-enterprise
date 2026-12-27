/**
 * 查人时传进来的是代词（T-1232）：「他」当名字去查必然落空，答成「未找到他」是误导。不查，让模型反问是哪位。
 */
export const 代词 = /^(他|她|他们|她们|对方|这位|那位|这个人|那个人|此人)$/;
/** 这几个工具里拿来认人的那个参数；get_customer 给了 id 的不管 name */
const 认人参数: Record<string, string> = { find_person: "name", get_customer: "name", search_customers: "query" };

export function 代词拦(工具: string, args: Record<string, unknown>) {
  const 键 = 认人参数[工具];
  const 值 = 键 && !(工具 === "get_customer" && args.id) ? args[键] : undefined;
  if (typeof 值 !== "string" || !代词.test(值.trim())) return null;
  return {
    summary: `不知道「${值.trim()}」指谁`,
    data: { 不知道指谁: `「${值.trim()}」是代词，不是名字，没有拿它去查。上文认得出是哪一位就用那一位的名字再查；认不出就反问用户指的是哪位。不要说未找到。` },
    records: undefined, 上次跟进: undefined,
  };
}
