/**
 * 改期卡说的是不是原来约的那件（T-1364 认不准）：模型说是改期，但两件事没有一个词对得上时不算同一件，
 * 原来那件留着，新的照另一件事记（写回处会点名现有那件）。只剩「沟通」「跟进」这类虚词、比不出来的，听模型的。
 */
const 同类: readonly [RegExp, string][] = [
  [/上门|拜访|见面|面谈|当面|登门|会面|碰面|现场|去一趟|过去看/g, "【见面】"],
  [/打?电话|致电|通话|回电/g, "【电话】"],
  [/视频会议|线上会议|视频会|开会|会议/g, "【会议】"],
  [/寄样品?|送样品?|样品/g, "【样品】"],
];
const 虚词 = /客户|公司|项目|产品|沟通|确认|安排|时间|跟进|联系|处理|推进|讨论|了解|情况|事宜|相关|下一步|改期|改到|改为|推迟|提前|原来|原定|约好|约定|继续|再次|一下|上午|下午|早上|晚上|中午|今天|明天|后天|下?下?(?:周|星期|礼拜)[一二三四五六日天]|\d+|[一二三四五六七八九十]+[月日号点]|.总(?![监部包装])|先生|女士|小姐|经理|老板/g;

/** 名字们：客户名、联系人名，两边都有也不算对上 */
export function 是同一件事(原: string, 新: string, 名字们: readonly string[] = []): boolean {
  const [甲, 乙] = 实词们(原, 新, 名字们);
  return !甲.size || !乙.size || [...甲].some((x) => 乙.has(x));
}

/** 严的一头（T-1461 服务端自己补标记用）：两边都有实词、且对得上才算，比不出来的不算 */
export function 实词对得上(原: string, 新: string, 名字们: readonly string[] = []): boolean {
  const [甲, 乙] = 实词们(原, 新, 名字们);
  return [...甲].some((x) => 乙.has(x));
}

function 实词们(原: string, 新: string, 名字们: readonly string[]): [Set<string>, Set<string>] {
  const 拆 = (话: string) => {
    let s = 话.normalize("NFKC");
    for (const n of 名字们) if (n.trim().length > 1) s = s.replaceAll(n.trim(), " ");
    for (const [词, 归] of 同类) s = s.replace(词, 归);
    const 类 = s.match(/【..】/g) ?? [];
    const 段 = s.replace(/【..】/g, " ").replace(虚词, " ").match(/[\p{L}]+/gu) ?? [];
    return new Set([...类, ...段.flatMap((x) => Array.from({ length: Math.max(0, x.length - 1) }, (_, i) => x.slice(i, i + 2).toLowerCase()))]);
  };
  return [拆(原), 拆(新)];
}
