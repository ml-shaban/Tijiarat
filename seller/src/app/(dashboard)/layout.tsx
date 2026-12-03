import { RequireAuth } from "@tijiarat/shared/auth/require-auth";
import { SellerShell } from "@/components/seller-shell";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth minRole="USER">
      <SellerShell>{children}</SellerShell>
    </RequireAuth>
  );
}
