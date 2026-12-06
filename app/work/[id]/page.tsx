import { notFound } from "next/navigation";
import { session } from "@/lib/data";
import { getFmt, getLang, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import type { MessageKey } from "@/lib/i18n";
import { Shell } from "../../_components/Shell";
import UpdateForm from "./UpdateForm";
import { TaskPhotos } from "../../_components/TaskPhotos";

const STATUS: Record<string, { key: MessageKey; tone: string }> = {
  pending: { key: "work.status.pending", tone: "info" },
  accepted: { key: "work.status.accepted", tone: "success" },
  returned: { key: "work.status.returned", tone: "attention" },
  draft: { key: "work.status.draft", tone: "neutral" },
};

// A contractor's task: the brief, their updates and their review results.
export default async function Work({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const fmt = await getFmt();
  const lang = await getLang();
  const { id } = await params;
  const { db, user } = await session();
  const { data } = await db.from("assignments").select("id,title,contractor_id").eq("id", id).maybeSingle();
  if (!data) notFound();
  const mine = data.contractor_id === user.id;
  const { data: updates } = await db.from("task_updates")
    .select("id,body,status,review_note,created_at,sent_at,task_files(id)")
    .eq("assignment_id", id).order("created_at", { ascending: false });
  const list = updates ?? [];
  const returned = mine ? list.find((u) => u.status === "returned") : undefined;

  return (
    <Shell back={{ href: "/workspace", label: t("nav.today") }} title={data.title}>
      <a className="link-row" href={"/api/files/" + data.id}>
        <span className="row"><Icon name="upload" />{t("work.attachment")}</span>
        <Icon className="chev" name="chevron" />
      </a>

      {mine && (returned ? (
        <section className="section">
          <p className="notice attention"><Icon name="alert" />{t("work.returnedNote")} {returned.review_note}</p>
          <UpdateForm taskId={id} lang={lang} returned={{ id: returned.id, body: returned.body }} />
        </section>
      ) : (
        <section className="section">
          <h2 className="section-title"><Icon name="camera" />{t("work.newUpdate")}</h2>
          <p className="hint">{t("work.newUpdateHint")}</p>
          <UpdateForm taskId={id} lang={lang} />
        </section>
      ))}

      <section className="section">
        <h2 className="section-title">{t("work.updates")}</h2>
        {list.length === 0 && <p className="hint">{t("work.noUpdates")}</p>}
        {list.map((u) => (
          <article key={u.id} className="entry">
            <div className="row spread">
              <span className={"status " + STATUS[u.status].tone}>{t(STATUS[u.status].key)}</span>
              <span className="muted">{fmt.time(u.sent_at ?? u.created_at)}</span>
            </div>
            <p className="entry-body">{u.body}</p>
            <TaskPhotos files={u.task_files ?? []} />
            {u.review_note && u.status !== "returned" && <p className="hint">{u.review_note}</p>}
          </article>
        ))}
      </section>
    </Shell>
  );
}
