import { redirect } from "next/navigation";

// "My classes" now lives as a tab on the Classes page; keep old links working.
export default function CustomerMyClassesRedirect() {
  redirect("/customer/classes?tab=mine");
}
