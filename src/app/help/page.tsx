import { HelpHome } from "@/components/help/HelpHome";
import { getHelpSections } from "@/lib/help/catalog";

export default function HelpPage() {
  const sections = getHelpSections();
  return <HelpHome sections={sections} />;
}
