import { getLang, getT } from "@/lib/lang";
import { Shell } from "../_components/Shell";
import OutboxList from "./OutboxList";

export default async function Outbox() {
  const t = await getT();
  return (
    <Shell back={{ href: "/workspace", label: t("nav.today") }} title={t("outbox.title")}>
      <OutboxList lang={await getLang()} />
    </Shell>
  );
}
