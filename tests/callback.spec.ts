import {test,expect} from "@playwright/test";
import {admin,ok,password} from "../scripts/fixtures.mjs";
import {randomUUID} from "node:crypto";

test("local invite and recovery token links, reuse and cancelled callback",async({page})=>{
 const service=admin(),address="invite-"+randomUUID()+"@example.test";
 const invite=ok(await service.auth.admin.generateLink({type:"invite",email:address}));
 const userId=invite.user.id;
 try{
  const invitePath="/auth/callback?type=invite&token_hash="+encodeURIComponent(invite.properties.hashed_token);
  await page.goto(invitePath);
  await expect(page).toHaveURL(/auth\/password/);
  await page.locator('input[name=password]').fill(password!);
  await page.getByRole("button",{name:"บันทึก"}).click();
  await expect(page.getByText("รอรับสิทธิ์จากผู้ดูแล")).toBeVisible({ timeout: 20_000 });
  await page.goto(invitePath);
  await expect(page).toHaveURL(/auth\/error/);
  const recovery=ok(await service.auth.admin.generateLink({type:"recovery",email:address}));
  await page.goto("/auth/callback?type=recovery&token_hash="+encodeURIComponent(recovery.properties.hashed_token));
  await expect(page).toHaveURL(/auth\/password/);
  await page.locator("input[name=password]").fill(randomUUID());
  await page.getByRole("button",{name:"บันทึก"}).click();
  await expect(page).toHaveURL(/workspace/);
  await page.goto("/auth/callback?error=access_denied");
  await expect(page).toHaveURL(/auth\/error/);
 }finally{ok(await service.auth.admin.deleteUser(userId))}
});

test("revoked assignment closes the open deep link and its file endpoint",async({page})=>{
 const db=admin(),id="10000000-0000-4000-8000-000000000006";
 const grant=ok(await db.from("assignments").select("contractor_id").eq("id",id).single());
 await page.goto("/auth/login");
 await page.locator("[name=email]").fill("phase1-contractor@example.test");
 await page.locator("[name=password]").fill(password!);
 await page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
 await expect(page).toHaveURL(/workspace/);
 await page.goto("/work/"+id);
 await expect(page.getByRole("heading",{name:"a1"})).toBeVisible();
 try{
  ok(await db.from("assignments").update({contractor_id:null}).eq("id",id));
  await page.reload();
  await expect(page.getByRole("heading",{name:"a1"})).toHaveCount(0);
  expect((await page.request.get("/api/files/"+id)).status()).toBe(404);
 }finally{ok(await db.from("assignments").update(grant).eq("id",id))}
});


// Staff grants live in site_members and org_heads; removing the row must close
// an already open deep link, its file endpoint and the workspace list.
const staff:[string,string,Record<string,string>,string][]=[
 ["foreman","site_members",{site_id:"10000000-0000-4000-8000-000000000003"},"a2"],
 ["sitehead","site_members",{site_id:"10000000-0000-4000-8000-000000000004"},"b1"],
 ["chief","org_heads",{org_id:"10000000-0000-4000-8000-000000000001"},"b1"],
];
const work:Record<string,string>={a2:"10000000-0000-4000-8000-000000000007",b1:"10000000-0000-4000-8000-000000000008"};
for(const [role,table,scope,task] of staff)
test("revoked "+role+" loses the open deep link, file endpoint and workspace",async({page})=>{
 const db=admin(),id=work[task];
 const user=ok(await db.auth.admin.listUsers({perPage:1000})).users.find((u:{email?:string})=>u.email==="phase1-"+role+"@example.test")!;
 const match={user_id:user.id,...scope},rows=ok(await db.from(table).select("*").match(match));
 expect(rows).toHaveLength(1);
 await page.goto("/auth/login");
 await page.locator("[name=email]").fill("phase1-"+role+"@example.test");
 await page.locator("[name=password]").fill(password!);
 await page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
 await expect(page).toHaveURL(/workspace/);
 await page.goto("/work/"+id);
 await expect(page.getByRole("heading",{name:task})).toBeVisible();
 expect((await page.request.get("/api/files/"+id)).status()).toBe(200);
 try{
  ok(await db.from(table).delete().match(match));
  await page.reload();
  await expect(page.getByRole("heading",{name:task})).toHaveCount(0);
  expect((await page.request.get("/api/files/"+id)).status()).toBe(404);
  await page.goto("/workspace");
  await expect(page.getByText("รอรับสิทธิ์จากผู้ดูแล")).toBeVisible();
 }finally{ok(await db.from(table).upsert(rows))}
});
