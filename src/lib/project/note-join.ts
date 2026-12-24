/** 从 db.ts 搬出（T-1056，只为它不再变长） */

/** 节点变更备注：原因、自动推进理由、原下一步，按行拼；都空 = null */
export function 拼备注(...段: (string | null | undefined)[]): string | null {
  return 段.filter(Boolean).join("\n") || null;
}
