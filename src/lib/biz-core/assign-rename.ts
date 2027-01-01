/**
 * 「分配方式」改名时记曾用名（T-0710）：改名不回写客户 / 项目上已存的旧数据，连改两次（甲→乙→丙）后存着「乙」的数据要还认得出是哪一项。
 * 曾用名放同一张字典表 EntDictItem，另立一类 kind = assignOld（停用、不进任何下拉），id 带着归哪一项（assign-five.ts 曾用名id）；不加迁移，
 * 认名的地方和字典行同一句读出来，不多一句查询。
 */
import { 查完再写 } from "@/lib/check-then-write";
import { 五种分配方式, 分配方式曾用类, 曾用名id, 曾用名归哪项 } from "@/lib/biz-core/assign-five";

export const 曾用名占用话 = (新名: string, 主人: string): string => `「${新名}」是「${主人}」用过的名字，已有的客户和项目还记着它，请换一个名字`;

/** 改字典 assign 的一项（改名 / 启用）。新名是别的项的原名或曾用名就拒（会认错）；改回自己用过的名字可以 */
export async function 改分配方式项(id: string, data: { name?: string; active?: boolean }): Promise<{ ok: true } | { ok: false; error: string }> {
  return 查完再写(async (tx) => {
    const 行们 = await tx.entDictItem.findMany({ where: { OR: [{ kind: "assign" }, { kind: 分配方式曾用类 }] }, select: { id: true, kind: true, name: true } });
    const 现 = 行们.find((x) => x.id === id);
    if (!现) return { ok: false as const, error: "这个选项已经不在了，刷新看看" };
    const 新名 = data.name;
    if (新名 !== undefined && 新名 !== 现.name) {
      if (行们.some((x) => x.kind === "assign" && x.name === 新名)) return { ok: false as const, error: `已经有「${新名}」了` };
      const 项号 = 五种分配方式.findIndex((_, i) => id === `dict-assign-${i}`); // 不是固定五项（老库里自己加的）= -1
      const 曾用 = 行们.find((x) => x.kind === 分配方式曾用类 && x.name === 新名);
      const 原名号 = (五种分配方式 as readonly string[]).indexOf(新名);
      const 主人号 = 曾用 ? 曾用名归哪项(曾用.id) : 原名号 >= 0 ? 原名号 : null;
      if (主人号 !== null && 主人号 !== 项号) {
        return { ok: false as const, error: 曾用名占用话(新名, 行们.find((x) => x.id === `dict-assign-${主人号}`)?.name ?? 五种分配方式[主人号]) };
      }
      if (曾用) await tx.entDictItem.delete({ where: { id: 曾用.id } }); // 改回自己用过的名字：它又是现名了
      if (项号 >= 0) await tx.entDictItem.create({ data: { id: 曾用名id(项号, 现.name), kind: 分配方式曾用类, name: 现.name, sort: 项号, active: false } });
    }
    await tx.entDictItem.update({ where: { id }, data });
    return { ok: true as const };
  });
}
