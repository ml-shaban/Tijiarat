import type { Category } from "@tijiarat/shared/marketplace";
import { BookOpen, Briefcase, Car, Dumbbell, Factory, Home, LayoutGrid, PawPrint, Shirt, Smartphone, Sofa, Tv, Wrench, type LucideIcon } from "lucide-react";

// The icon names stored on categories (backend prisma/seed-data/categories.ts).
const ICONS: Record<string, LucideIcon> = {
  smartphone: Smartphone, tv: Tv, car: Car, home: Home, sofa: Sofa, shirt: Shirt, dumbbell: Dumbbell, book: BookOpen,
  paw: PawPrint, factory: Factory, wrench: Wrench, grid: LayoutGrid, briefcase: Briefcase,
};

export function CategoryIcon({ category, className }: { category: Pick<Category, "icon">; className?: string }) {
  const Icon = ICONS[category.icon ?? ""] ?? LayoutGrid;
  return <Icon className={className} aria-hidden />;
}

export const countLabel = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "ad" : "ads"}`;
