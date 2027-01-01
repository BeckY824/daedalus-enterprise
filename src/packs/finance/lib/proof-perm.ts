/** 发票、回款凭证：谁能做什么（从 proof-db 拆出，proof-db 原样转出口）。纯函数，服务端判 */
import { 能编辑项目, 能填结算, 能撤销结算确认, 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能看合同, type 合同项目 } from "@/lib/project/contracts-db";
import { 口径 } from "@/lib/project-core/proof-switch";
import { 能传凭证口径, type 凭证上传口径 } from "@/lib/project-core/proof-rules";

// ---------------------------------------------------------------- 谁能做什么（纯函数，服务端判）

/** 能不能看这个项目的发票 / 凭证 / 确认：同看合同金额 */
export const 能看凭证 = 能看合同;

/** 能不能写（录 / 改 / 作废）这个项目的发票。不含「结算确认后」的限制（见 确认后能改发票，事务里单判） */
export function 能写发票(me: 谁, org: 组织 | null, p: 合同项目): boolean {
  if (!能看凭证(me, org, p) || p.deletedAt || p.pooledAt) return false;
  return 能填结算(me, org);
}

/** 能不能给这个项目的回款传 / 删凭证：按 ② 口径（默认负责人 + 财务；系统管理员两种都行） */
export function 能传回款凭证(me: 谁, org: 组织 | null, p: 合同项目, 凭证口径: 凭证上传口径 = 口径.凭证谁能传): boolean {
  if (!能看凭证(me, org, p) || p.deletedAt || p.pooledAt) return false;
  return 能传凭证口径({ 系统管理员: 是系统管理员(me, org), 负责人: 能编辑项目(me, p, org), 财务: 能填结算(me, org) }, 凭证口径);
}

/** 能不能确认回款：财务名单 + 系统管理员 */
export function 能确认回款(me: 谁, org: 组织 | null, p: 合同项目): boolean {
  return 能看凭证(me, org, p) && !p.deletedAt && !p.pooledAt && 能填结算(me, org);
}

/** 能不能撤销回款确认：只有系统管理员（同撤销结算确认） */
export function 能撤销回款确认(me: 谁, org: 组织 | null, p: 合同项目): boolean {
  return 能看凭证(me, org, p) && !p.deletedAt && !p.pooledAt && 能撤销结算确认(me, org);
}
