/**
 * 岗位接任的纯函数（T-0565②，E-1456；不引任何东西，org-core / offboard-scope 都用）。
 * 一条接任 = 原岗位人 from → 接任者 to。表：接任者 → 他直接接任过的原岗位人们；前任们 = 沿这张表往回找到底（A→B→C：C 的前任们 = B、A）。
 */
export type 接任行 = { fromUserId: string; toUserId: string };
export type 接任表 = ReadonlyMap<string, ReadonlySet<string>>;

/** 要不要去读接任表：没有停用的人、或没有市场管理角色，接任不起任何作用（可见只给市场管理看停用下属），不多发这一条查询 */
export function 要读接任表(users: readonly { active: boolean }[], members: readonly { bizRole: string | null }[]): boolean {
  return users.some((u) => !u.active) && members.some((m) => (m.bizRole ?? "").includes("marketing_mgr"));
}

/** 把库里的接任行排成「接任者 → 直接前任们」；自己接自己的行（不该有）丢掉 */
export function 建接任表(行们: readonly 接任行[] | undefined): 接任表 | undefined {
  if (!行们?.length) return undefined;
  const 表 = new Map<string, Set<string>>();
  for (const { fromUserId, toUserId } of 行们) {
    if (!fromUserId || !toUserId || fromUserId === toUserId) continue;
    const 集 = 表.get(toUserId) ?? new Set<string>();
    集.add(fromUserId);
    表.set(toUserId, 集);
  }
  return 表.size ? 表 : undefined;
}

/** 某人的全部前任（含多级链，不含自己）；表里有环也不会死循环（见过的不再走） */
export function 前任们of(表: 接任表 | undefined, 我: string): ReadonlySet<string> {
  const 出 = new Set<string>();
  if (!表) return 出;
  const 待 = [...(表.get(我) ?? [])];
  while (待.length) {
    const x = 待.pop()!;
    if (出.has(x) || x === 我) continue;
    出.add(x);
    for (const y of 表.get(x) ?? []) 待.push(y);
  }
  return 出;
}

/** 登记前的检查：不许自己接自己、不许成环（接任者本来就是原岗位人的前任，再登记就绕回去了）；没问题 = null */
export function 接任问题(表: 接任表 | undefined, from: string, to: string): string | null {
  if (!from || !to) return "要选原岗位人和接任者";
  if (from === to) return "原岗位人和接任者不能是同一个人";
  if (前任们of(表, from).has(to)) return "这两人已经反过来接任过，不能绕成一圈";
  return null;
}
