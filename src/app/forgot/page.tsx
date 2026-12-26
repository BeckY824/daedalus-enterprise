import Link from "next/link";
import AuthShell from "../login/AuthShell";
import { multiTenant } from "@/lib/tenant/context";
import ForgotForm from "./ForgotForm";
import { 能找回密码 } from "@/lib/tenant/password-reset";
import { 企业版门口 } from "@/lib/enterprise/brand";

/**
 * 必须动态渲染：能不能自助找回取决于运行时的 MULTI_TENANT 和 SMTP_*，
 * 而这一页默认会被预渲染成静态页——那样构建时是什么样，容器里就永远是什么样，
 * 表现是「邮件通道配好了，找回密码页还写着请联系我们」。
 */
export const dynamic = "force-dynamic";

export function generateMetadata() {
  const 门口名 = 企业版门口();
  return 门口名 ? { title: 门口名.名 ?? "找回密码" } : {};
}

export default async function ForgotPage() {
  if (能找回密码()) {
    return <ForgotForm />;
  }

  /**
   * 通道没配好（或者这是自部署版）时不画表单。
   * 画一个填了没反应的表单，比直说「这条路现在走不通」更糟：
   * 人会一直等一封永远不会来的信。
   */
  /*
    原来这里写「设置管理 → 用户管理」，那个地方早就不叫这个名字了（排查 J-182）：现在是「设置 → 成员与部门」
  */
  if (企业版门口() && !multiTenant()) {
    return (
      <AuthShell 门="自部署" 居中 标题="忘了密码" 说明="忘了密码，请系统管理员重置。">
        <p className="auth-alt">
          <Link href="/login">返回登录</Link>
        </p>
      </AuthShell>
    );
  }
  return (
    <AuthShell 门={multiTenant() ? "托管版" : "自部署"} 标题="找回密码" 说明="这个部署还没开通自助找回。">
      <p className="auth-alt">
        {multiTenant()
          ? "请从官网联系我们，我们人工帮你重置。"
          : "请找你们的管理员，在「设置 → 成员与部门」里帮你重置密码。"}
      </p>
      <p className="auth-alt">
        <Link href="/login">返回登录</Link>
      </p>
    </AuthShell>
  );
}
