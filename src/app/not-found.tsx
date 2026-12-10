import type { Metadata } from "next";
import { connection } from "next/server";
import StatePage from "@/components/StatePage";
import { getSessionUser } from "@/lib/auth";
import { 自定产品名 } from "@/lib/enterprise/brand";

/**
 * 顶层 404：地址根本不对应任何一条路由的时候（`/students`、手打错的路径、旧书签）。
 *
 * **和 `(app)/not-found.tsx` 不是一回事**，两个都要有。
 * 那一个是「路由对、记录没了」（`/customers/已删掉的 id`），它渲染在应用壳里面，
 * 左边侧栏还在，所以只要把人送回列表。
 * 这一个渲染在壳外面——没有侧栏，没有导航，一个字都没有的时候
 * Next 会兜出它自带的那张英文 `404 | This page could not be found`，
 * 中文产品里突然冒出一行英文系统页，比 404 本身更让人愣住。
 *
 * 所以这里自己画一张，规矩和其余三态一样：发生了什么、为什么、接下来做什么。
 */
// 标题里的产品名跟部署设的走（CRM_PRODUCT_NAME，企业版），没设照旧
// connection()：强制请求时再算，顶层 404 不在 next build 时预渲染，标题不被定死成构建时的环境变量
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return { title: `没有找到这个页面 · ${自定产品名() ?? "Daedalus CRM"}` };
}

/** 已登录的人（会话票认得出）没有「去登录」：点了只会被登录页弹回首页；认人出错当没登录，按钮照给 */
export async function 已登录吗(): Promise<boolean> {
  try {
    return !!(await getSessionUser());
  } catch {
    return false;
  }
}

export default async function NotFound() {
  const 登录了 = await 已登录吗();
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <StatePage
        标题="没有找到这个页面"
        说明="这个地址不对应任何一个页面——可能是链接打错了，也可能是这一页改过地址。回首页从侧栏走一遍最快。"
        动作={{ label: "回首页", href: "/dashboard" }}
        次动作={登录了 ? undefined : { label: "去登录", href: "/login" }}
      />
    </div>
  );
}
