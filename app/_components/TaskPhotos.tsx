// Photos of a contractor update (served through /api/task-media with RLS).
export function TaskPhotos({ files }: { files: { id: string }[] }) {
  if (!files.length) return null;
  return (
    <div className="entry-photos">
      {files.map((f, i) => (
        <a key={f.id} href={"/api/task-media/" + f.id} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, per-request media */}
          <img src={"/api/task-media/" + f.id + "?w=640"} alt={`รูปที่ ${i + 1}`} loading="lazy" />
        </a>
      ))}
    </div>
  );
}
