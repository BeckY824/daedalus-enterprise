/**
 * 页面动作写名字之前的把关（T-1099），判断全在 name-restore.ts。单放一个文件：限定层引着 name-restore.ts，
 * 那边不能反过来引 lib/prisma（成环；测试里换掉 lib/prisma 时还会拿到真库）。
 */
import { defaultClient } from "@/lib/prisma";
import { 打码名错误, 写里有打码名, 名字写前把关, type 名字读 } from "@/lib/name-restore";
import { 有规矩 } from "@/lib/house-rules";

/** 换好原号的 data；认不出回一句给人看的话（不调也有限定层兜着，只是动作会抛错）。认原号同限定层，走没套限定的客户端 */
export async function 入口名字把关<T extends object>(model: string, id: string | null | undefined, data: T): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  if (!有规矩("回收站") || !写里有打码名(model, "create", { data })) return { ok: true, data };
  try {
    const 出 = await 名字写前把关(defaultClient as unknown as 名字读, model, "update", { data, ...(id ? { where: { id } } : {}) });
    return { ok: true, data: 出.data };
  } catch (e) {
    if (e instanceof 打码名错误) return { ok: false, error: e.message };
    throw e;
  }
}
