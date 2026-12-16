import type { Metadata } from "next";
import Welcome from "./welcome";
export const metadata: Metadata = {
  title: "Almostflow — One day. One clear focus.",
  description:
    "Plan your day around real commitments. Bring tasks, habits, focus sessions and your calendar into one personal workspace.",
};
export default function Page() {
  return <Welcome />;
}
