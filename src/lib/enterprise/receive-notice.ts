/** 新成员首次登录提示（E-1240）要不要弹：记过「待提示」、没自己动过接收设置、且能接收线索（同设置页显示接收设置的判定：不能当负责人 = 不弹） */
import { 不能当负责人 } from "@/lib/enterprise/owners";
import { 该弹接收提示 } from "./receive-self";

export async function 要弹接收提示(userId: string): Promise<boolean> {
  if (!(await 该弹接收提示(userId))) return false;
  return (await 不能当负责人(userId)) === null;
}
