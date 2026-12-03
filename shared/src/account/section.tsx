import { Card, CardContent } from "../ui/card";

/** The heading and card used by account and profile screens. */
export const Title = ({ children }: { children: React.ReactNode }) => <h1 className="font-display text-2xl font-bold">{children}</h1>;

export function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}
