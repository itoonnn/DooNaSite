import { notFound } from "next/navigation";
import { session } from "@/lib/data";
import { getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { Shell } from "../../_components/Shell";

export default async function Work({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const { id } = await params;
  const { db } = await session();
  const { data } = await db.from("assignments").select("id,title").eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <Shell back={{ href: "/workspace", label: t("nav.today") }} title={data.title}>
      <a className="link-row" href={"/api/files/" + data.id}>
        <span className="row"><Icon name="upload" />{t("work.attachment")}</span>
        <Icon className="chev" name="chevron" />
      </a>
    </Shell>
  );
}
