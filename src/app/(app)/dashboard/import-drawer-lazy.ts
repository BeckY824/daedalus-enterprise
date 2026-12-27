import dynamic from "next/dynamic";

/*
  导入抽屉不进首页的包：它连着切分、核对、撤销一整套，大多数人打开首页并不粘东西。
  第一次要打开时才去拿，拿到以后一直挂着（关上再开和原来一样，不重新加载）。
  指到「粘一段聊天」上、或框里冒出「要切成客户吗」那条提示时先去拿，点下去基本不用等
*/
const 拿导入抽屉 = () => import("../customers/ImportDrawer");
export const ImportDrawer = dynamic(拿导入抽屉, { ssr: false });
export function 预载导入抽屉() {
  void 拿导入抽屉();
}
