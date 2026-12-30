import { headers } from "next/headers";
import { redirect } from "next/navigation";
import "./login.css";
import LoginForm from "./LoginForm";
import { 能找回密码 } from "@/lib/tenant/password-reset";
import { multiTenant } from "@/lib/tenant/context";
import { 自助注册已关闭 } from "@/lib/tenant/signup-policy";
import { 企业版门口 } from "@/lib/enterprise/brand";
import { 读演示名单 } from "@/lib/enterprise/demo-switch";
import DemoLogin from "./DemoLogin";
import { 服务端零散口, type 飞书登录失败 } from "@/packs/misc-server-steps";
import { 有规矩 } from "@/lib/house-rules";
import { 读授权 } from "@/lib/license";
import { 登录页页脚 } from "@/lib/license-view";
import { 站内路径, 飞书登录地址 } from "@/lib/safe-next";

/** 飞书登录没成时，回调带回来的原因（/login?reason=feishu-<原因>）怎么跟人说 */
const 飞书原因: Record<飞书登录失败, string> = {
  off: "这个部署没有接飞书登录。无法登录请联系管理员。",
  state: "飞书登录超时或被打断了，请再点一次「用飞书登录」。",
  denied: "你在飞书里取消了授权，没有登录。",
  exchange: "没能从飞书取到你的身份，请稍后再试；一直不行请联系管理员。",
  nomatch: "CRM 里没有认出你的飞书账号。无法登录请联系管理员。",
  dup: "CRM 里有不止一个账号对得上你的飞书账号，认不出是哪个。无法登录请联系管理员。",
  taken: "对得上你的 CRM 账号已经绑定了别的飞书身份。无法登录请联系管理员。",
  inactive: "你的 CRM 账号已停用。无法登录请联系管理员。",
  nopack: "这个账号只能用发货待办，这个版本没有开通",
};

/**
 * 必须动态渲染：要不要画「忘记密码」取决于运行时的 MULTI_TENANT 和 SMTP_*。
 * 默认会被预渲染成静态页，那样构建时是什么样，容器里就永远是什么样。
 */
export const dynamic = "force-dynamic";

export function generateMetadata() {
  const 门口名 = 企业版门口();
  return 门口名 ? { title: 门口名.名 ?? "登录" } : {};
}

/** 飞书内置浏览器的 UA 带 Lark/x.y 或 Feishu/x.y */
const 在飞书里 = (ua: string) => /\b(lark|feishu)\b/i.test(ua);

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string | string[]; admin?: string | string[]; next?: string | string[] }> }) {
  /* 演示部署（CRM_DEMO_SWITCH=1）：不要密码，选人就进。开关关着读出来是 null，走下面的正常登录 */
  const 演示名单 = await 读演示名单();
  const { reason, admin, next } = await searchParams;
  const 去处 = 站内路径(next) ?? undefined;
  if (演示名单) return <DemoLogin 名单={演示名单} 产品名={企业版门口()?.名 ?? undefined} 居中={!!企业版门口() && !multiTenant()} 去处={去处} />;

  /*
    登录框那一格叫什么，取决于这个部署里账号长什么样：
      托管版  —— 注册就是邮箱验证码开的号，只有邮箱（设计稿 20/AUTH：登录统一使用邮箱）
      自部署  —— 管理员在设置里建的成员，登录名是 admin、zhangsan 这样的用户名
    写死一个的话，另一半人会对着一个填不进去的框反复试。
  */
  const 有飞书 = (await 服务端零散口.飞书登录凭据()) !== null;
  /*
    在飞书里点通知进来的（11-06）：本来就是飞书身份，不用再多按一下「用飞书登录」，直接走授权，回到那一页。
    只在带 next 时：退出登录后回到的 /login 不带 next，不会被自动登回去；
    带 reason 的是刚失败回来的，不再自动走，免得来回跳；?admin=1 是管理员要用密码。
  */
  if (有飞书 && 去处 && !reason && admin !== "1" && 在飞书里((await headers()).get("user-agent") ?? "")) redirect(飞书登录地址(去处));
  const 飞书没成 = typeof reason === "string" && reason.startsWith("feishu-") ? 飞书原因[reason.slice(7) as 飞书登录失败] : undefined;
  /* 商业版页脚：只企业版且非托管才有（与「居中」同条件）；只原样显示授权文件里的有效期，不比较、不变色、不拦登录（2.2 口径） */
  const 居中卡 = 有规矩("部署") && !multiTenant();
  const 页脚 = 登录页页脚(居中卡, 读授权);
  return (
    <LoginForm
      页脚={页脚}
      /* 企业版配了飞书应用才有「用飞书登录」（packs/feishu/lib/feishu-login.ts） */
      飞书登录={有飞书}
      初始错误={飞书没成}
      可找回密码={能找回密码()}
      用邮箱={multiTenant()}
      /* 注册入口两端一致（2026-09-20）。托管版才有自助注册这回事：
         自部署的成员是管理员在设置里建的，那儿没有注册这条路。
         关掉自助注册（SIGNUP_REDIRECT）时这个入口跟着消失，和桌面端问 policy 得到的答案同源。 */
      可注册={multiTenant() && !自助注册已关闭()}
      注册地址="/signup"
      产品名={企业版门口()?.名 ?? undefined}
      /* 企业版（自部署）：去掉左栏、正中一张卡；配了飞书时只有飞书登录（U-登录-01，11-03） */
      居中={居中卡}
      /* 隐藏的系统管理员入口 /login?admin=1：配了飞书时才有意义，只露表单；能不能登服务端另判（lib/enterprise/password-login.ts） */
      管理员入口={admin === "1"}
      去处={去处}
    />
  );
}
