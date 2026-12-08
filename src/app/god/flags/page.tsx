import { FlagToggleList } from "@/components/god/FlagToggleList";
import { godListFlags, requirePlatformOperator } from "@/lib/god/admin";

export default async function GodFlagsPage() {
  const gate = await requirePlatformOperator();
  if (!gate.ok) return null;

  const flags = await godListFlags();

  return (
    <div className="god-page">
      <header className="god-hero god-hero-compact">
        <p className="god-kicker">Controls</p>
        <h1>Feature flags</h1>
        <p className="god-lede">
          Simple global toggles — not LaunchDarkly. Seeded:{" "}
          <code>portal</code>, <code>payments_mock</code>.
        </p>
      </header>

      <FlagToggleList flags={flags} />
    </div>
  );
}
