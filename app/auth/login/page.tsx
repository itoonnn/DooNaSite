import { getLang } from "@/lib/lang";
import { ClearOfflinePages } from "../../_components/ClearOfflinePages";
import LoginForm from "./LoginForm";

export default async function Login() {
  return (
    <>
      <ClearOfflinePages />
      <LoginForm initialLang={await getLang()} />
    </>
  );
}
