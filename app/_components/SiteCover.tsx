import type { ReactNode } from "react";
import { Icon, type IconName } from "@/lib/icons";

// A stable colour per site, so a site without a picture is still recognisable
// at a glance (the tile is the site's "face" when no photo exists).
function hue(seed: string) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

// Picture-first identity for a site: owner cover → latest report photo → tile.
// Pictures carry the meaning, so it works for people who cannot read the
// screen language. `children` is drawn over the picture (e.g. a status badge).
export function SiteCover({ name, seed, coverUrl, photoId, size = "hero", icon = "home", children }: {
  name: string;
  seed: string;
  coverUrl?: string | null;
  photoId?: string | null;
  size?: "hero" | "avatar";
  icon?: IconName;
  children?: ReactNode;
}) {
  const src = coverUrl ?? (photoId ? "/api/media/" + photoId + "?w=640" : null);
  const h = hue(seed);
  return (
    <div className={"cover cover-" + size} style={{ "--h": h } as React.CSSProperties}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- private media or SVG illustration
        <img className="cover-img" src={src} alt={name} loading="lazy" />
      ) : (
        <span className="cover-tile" role="img" aria-label={name}>
          <Icon name={icon} size={size === "hero" ? 56 : 28} />
        </span>
      )}
      {children && <div className="cover-over">{children}</div>}
    </div>
  );
}

// Latest photos for a card: small tiles of what was sent today.
export function PhotoStrip({ ids, label }: { ids: string[]; label: string }) {
  if (!ids.length) return null;
  const shown = ids.slice(0, 4);
  return (
    <div className="strip" aria-label={label}>
      {shown.map((id) => (
        // eslint-disable-next-line @next/next/no-img-element -- private media
        <img key={id} src={"/api/media/" + id + "?w=320"} alt="" loading="lazy" />
      ))}
      {ids.length > shown.length && <span className="strip-more">+{ids.length - shown.length}</span>}
    </div>
  );
}
