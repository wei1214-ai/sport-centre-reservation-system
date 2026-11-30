import Link from "next/link";

import { ClassBrowser } from "@/components/customer/class-browser";
import { MyClassesList } from "@/components/customer/my-classes-list";
import { PageHeader } from "@/components/ui/primitives";
import { requireRole } from "@/lib/auth";
import { cn } from "@/lib/utils";

export const metadata = { title: "Classes" };

const TABS = [
  { value: "browse", label: "Browse classes", href: "/customer/classes" },
  { value: "mine", label: "My classes", href: "/customer/classes?tab=mine" },
] as const;

export default async function CustomerClassesPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    view?: string;
    q?: string;
    sport?: string;
    difficulty?: string;
    availability?: string;
    sort?: string;
  }>;
}) {
  const params = await searchParams;
  const profile = await requireRole("customer");
  const tab = params.tab === "mine" ? "mine" : "browse";
  const view = params.view === "past" || params.view === "all" ? params.view : "active";

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Classes"
        subtitle={
          tab === "browse"
            ? "Find a sports class that matches your goals, then enrol with your monthly fee."
            : "Classes you have joined, with their trainer, next session and monthly fee."
        }
      />

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.href}
            className={cn(
              "rounded-full border px-5 py-2 text-[0.85rem] font-medium transition-colors",
              tab === t.value ? "border-ink bg-ink text-white" : "border-line bg-white/70 text-ink hover:bg-white",
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === "browse" ? (
        <ClassBrowser customerId={profile.id} params={params} />
      ) : (
        <MyClassesList customerId={profile.id} view={view} />
      )}
    </div>
  );
}
