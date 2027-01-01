/** 登录动作的回话（登录页和演示换人共用） */
export type LoginResult =
  | { ok: true }
  | { ok: false; error: string };
