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
          Simple global toggles — not LaunchDarkly. Live readers today are the
          AI flags (price-book draft, invoice reply triage).
        </p>
      </header>

      <FlagToggleList flags={flags} />
    </div>
  );
}
