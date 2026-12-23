import { redirect } from "next/navigation";

/** Ask is hidden in the app for now. Direct Ask URLs go home. */
export default function AskRedirectPage() {
  redirect("/");
}
