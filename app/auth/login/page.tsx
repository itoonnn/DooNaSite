import { getLang } from "@/lib/lang";
import LoginForm from "./LoginForm";

export default async function Login() {
  return <LoginForm initialLang={await getLang()} />;
}
