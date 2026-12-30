import { VerifyEmailAction } from "@/components/verify-email-action";

export const metadata = { title: "Verify your email", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ oobCode?: string | string[] }> }) {
  const params = await searchParams;
  const code = Array.isArray(params.oobCode) ? params.oobCode[0] : params.oobCode;
  return <VerifyEmailAction code={code} />;
}
