/**
 * 办完自己就看不到这条了（退回公海、转让、删除）：动作里的 revalidatePath 会让当前详情页先带着 404 回来，
 * 跳走前会闪一下「没有找到这条记录」（T-1757）。办之前记下本页，404 页认出是这回事就只说「正在返回」。
 * 只记在内存里：整页刷新、别人把客户转走，照旧是没有找到
 */
export const 盖多久 = 8000;
let 记下: { path: string; at: number } | null = null;

export const 收起离开 = () => { 记下 = null; };
export const 正在离开 = (path: string) => !!记下 && 记下.path === path && Date.now() - 记下.at < 盖多久;

/** 办一件可能让自己离开本页的事；走了(结果) 为 false（没成、挂审批、还看得到）或抛错就撤掉 */
// 动作返回到跳走（router.push、撤销条）之间不能加等待（定时器、另一次请求）：404 页会先把本页卸掉，跳转和撤销条跟着丢
export async function 盖着办<T>(办: () => Promise<T>, 走了: (结果: T) => boolean): Promise<T> {
  const 这次 = (记下 = { path: window.location.pathname, at: Date.now() });
  // 按后退回到这条：照实说看不到，不再盖
  window.addEventListener("popstate", 收起离开, { once: true });
  let 走 = false;
  try {
    const r = await 办();
    走 = 走了(r);
    // 盖多久从办成这一刻起算：动作自己慢过 盖多久 也要盖得住
    if (走) 这次.at = Date.now();
    return r;
  } finally {
    if (!走) 收起离开();
  }
}
