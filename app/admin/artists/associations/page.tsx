import {redirect} from "next/navigation";
import {requireAdmin} from "@/infrastructure/auth";

export default async function AssociationsPage() {
  await requireAdmin();
  redirect("/admin/artists/health");
}
