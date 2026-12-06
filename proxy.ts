import { updateSession } from "@/lib/supabase/proxy";
import { isLang } from "@/lib/i18n";
import { type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  // Invitation and shared links may carry ?lang=km so the screen opens in the
  // recipient's language before they sign in. Set it on the request too, so
  // this very render already uses it.
  const lang = request.nextUrl.searchParams.get("lang");
  if (isLang(lang)) request.cookies.set("lang", lang);
  const response = await updateSession(request);
  if (isLang(lang)) response.cookies.set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - images - .svg, .png, .jpg, .jpeg, .gif, .webp
     * Feel free to modify this pattern to include more paths.
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
