"use strict";
const KEYS={admin:"idfind2.admin"};
const S={PENDING:"Pending review",AVAILABLE:"Available",CLAIM_PENDING:"Pending"};
let reports=[],claims=[];
const $=id=>document.getElementById(id);
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function date(v){if(!v)return "-";const d=new Date(v+"T00:00:00");return isNaN(d)?v:d.toLocaleDateString();}
function chip(s){return `<span class="chip">${esc(s)}</span>`;}
function row(label,value){return `<div class="kv"><span>${esc(label)}</span><b>${esc(value||"-")}</b></div>`;}
let adminToken=sessionStorage.getItem("idfind2.adminToken")||"";
async function loadServerData(){
 if(!adminToken)return;
 try{
  const headers={Authorization:"Bearer "+adminToken};
  const [rr,cr]=await Promise.all([
   fetch("/api/admin/reports",{headers,cache:"no-store"}),
   fetch("/api/admin/claims",{headers,cache:"no-store"})
  ]);
  if(!rr.ok||!cr.ok)throw new Error("Could not load shared data. Please sign in again.");
  const rd=await rr.json(),cd=await cr.json();
  reports=Array.isArray(rd.reports)?rd.reports:[];
  claims=Array.isArray(cd.claims)?cd.claims:[];
  render();
 }catch(e){$("reports").innerHTML=`<div class="empty">${esc(e.message)}</div>`;}
}
function showPortal(on){$("loginPanel").hidden=on;$("adminPanel").hidden=!on;if(on)loadServerData();}
function render(){
 const f=$("filter").value,list=reports.filter(r=>f==="All"||r.type===f).slice().reverse();
 $("reports").innerHTML=list.length?list.map(r=>`<article class="item ${r.type==="Lost"?"lost":"found"}">
 <div class="item-head"><h3>${r.type==="Lost"?"Lost ID report":"Found ID report"}</h3>${chip(r.status)}</div>
 ${row("Student name",r.name)}${row("SR Code",r.srCode)}
 ${row("Course / Year",(r.course||"-")+" / "+(r.year||"-"))}${row("Contact",r.contact)}
 ${row(r.type==="Lost"?"Date lost":"Date found",date(r.date))}${row("Location",r.location)}
 ${row("Drop-off point",r.dropoff)}${row("Notes",r.notes)}${row("Submitted by",r.reporter)}
 ${r.type==="Found"&&r.status===S.PENDING?`<div class="actions"><button class="btn btn-green btn-sm" data-action="verify" data-id="${esc(r.id)}">Verify found ID</button><button class="btn btn-red btn-sm" data-action="reject-found" data-id="${esc(r.id)}">Reject</button></div>`:""}
 </article>`).join(""):'<div class="empty">No reports found.</div>';
 $("claims").innerHTML=claims.length?claims.slice().reverse().map(c=>{
  const r=reports.find(x=>x.id===c.reportId);
  return `<article class="item"><div class="item-head"><h3>Claim request - ${esc(c.name)}</h3>${chip(c.status)}</div>
  ${row("Claimant SR Code",c.srCode)}${row("Contact",c.contact)}
  ${row("Name on ID",r?.name)}${row("Drop-off point",r?.dropoff)}
  ${c.status==="Pending"?`<div class="actions"><button class="btn btn-green btn-sm" data-action="approve-claim" data-id="${esc(c.id)}">Approve claim</button><button class="btn btn-red btn-sm" data-action="reject-claim" data-id="${esc(c.id)}">Reject claim</button></div>`:""}
  </article>`;
 }).join(""):'<div class="empty">No claim requests yet.</div>';
}
$("adminLogin").addEventListener("submit",async e=>{
 e.preventDefault();
 try{
  const response=await fetch("/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:$("adminPassword").value})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Incorrect admin password");
  adminToken=data.token;sessionStorage.setItem("idfind2.adminToken",adminToken);$("loginError").hidden=true;showPortal(true);
 }catch(err){$("loginError").hidden=false;$("loginError").textContent=err.message||"Could not connect to server.";}
});
$("logoutBtn").addEventListener("click",async()=>{
 try{await fetch("/api/admin/logout",{method:"POST",headers:{Authorization:"Bearer "+adminToken}});}catch(e){}
 adminToken="";sessionStorage.removeItem("idfind2.adminToken");showPortal(false);
});
$("filter").addEventListener("change",render);
document.addEventListener("click",async e=>{
 const b=e.target.closest("[data-action]");if(!b)return;
 const id=b.dataset.id,action=b.dataset.action;
 if(action==="verify"||action==="reject-found"){
  const status=action==="verify"?"Available":"Rejected";
  await update(action==="verify"?"/api/admin/update-report":"/api/admin/update-report",{id,status},b,action==="verify"?"Found ID verified.":"Found report rejected.");
 }else if(action==="approve-claim"||action==="reject-claim"){
  if(action==="approve-claim"&&!confirm("Approve only after checking the student's physical ID or another valid proof. Continue?"))return;
  const status=action==="approve-claim"?"Approved":"Rejected";
  await update("/api/admin/update-claim",{id,status},b,"Claim "+status.toLowerCase()+".");
 }
});
async function update(url,payload,b,message){
 b.disabled=true;
 try{
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+adminToken},body:JSON.stringify(payload)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||"Could not save the update.");
  await loadServerData();alert(message);
 }catch(err){alert(err.message||"Could not connect to server.");b.disabled=false;}
}
$("resetBtn").addEventListener("click",()=>alert("For this demo, back up and clear private-data/reports.json and private-data/claims.json while the server is stopped."));
if(adminToken)showPortal(true);
setInterval(()=>{if(adminToken&&!$("adminPanel").hidden)loadServerData();},3000);
