import { redirect } from "next/navigation";

/** The D2C list is now a switch on the Customers page; old links and bookmarks land there. */
export default function D2CCustomersRoute() {
  redirect("/customers?channel=d2c");
}
