import { redirect } from "next/navigation";

export default function AddPage() {
  redirect("/?search=1");
}
