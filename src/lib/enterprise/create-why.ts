import type { 组织 } from "./org-core";
import { 只看的人, 只看某人要改话, 只读角色, 没设业务角色 } from "./permissions";

/** 新建按钮灰着写的那句：只有设了「只看某人」的给（T-0929）；别的不能新建的人照旧不摆 = undefined */
export const 只看新建挡话 = (org: 组织 | null, id: string): string | undefined => (只看的人(org, id) && !没设业务角色(org, id) && !只读角色({ id }, org) ? 只看某人要改话 : undefined);
