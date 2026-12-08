import { HelpHome } from "@/components/help/HelpHome";
import { getHelpSections, getHelpStartHere } from "@/lib/help/catalog";

export default function HelpPage() {
  const sections = getHelpSections();
  const startHere = getHelpStartHere();
  return <HelpHome sections={sections} startHere={startHere} />;
}
