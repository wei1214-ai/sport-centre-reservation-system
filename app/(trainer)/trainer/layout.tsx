import { AppShell } from "@/components/layout/app-shell";
import { requireTrainerContext } from "@/lib/trainer";
import { logoutAction } from "@/lib/auth-actions";

export default async function TrainerLayout({ children }: LayoutProps<"/trainer">) {
  const { profile, trainer } = await requireTrainerContext();

  return (
    <AppShell
      role="trainer"
      user={{
        fullName: profile.full_name,
        role: "trainer",
        initials: profile.full_name
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0]?.toUpperCase() ?? "")
          .join(""),
        subtitle: "Trainer",
        trainerId: trainer?.id,
      }}
      logoutAction={logoutAction}
    >
      {children}
    </AppShell>
  );
}
