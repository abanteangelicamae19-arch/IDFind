const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "private-data");
const REPORTS_FILE = path.join(DATA_DIR, "reports.json");
const CLAIMS_FILE = path.join(DATA_DIR, "claims.json");
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD_HASH = "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9";
const sessions = new Map();

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(REPORTS_FILE)) fs.writeFileSync(REPORTS_FILE, "[]");
if (!fs.existsSync(CLAIMS_FILE)) fs.writeFileSync(CLAIMS_FILE, "[]");

function readFile(file) {
  try { const data = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(data) ? data : []; }
  catch { return []; }
}
const readReports = () => readFile(REPORTS_FILE);
const readClaims = () => readFile(CLAIMS_FILE);
const write = (file, rows) => fs.writeFileSync(file, JSON.stringify(rows, null, 2));
const same = (a,b) => String(a||"").trim().toUpperCase() === String(b||"").trim().toUpperCase();
function send(res, code, body, type="application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
  res.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
}
function body(req) {
  return new Promise((resolve,reject) => {
    let raw="";
    req.on("data",chunk=>{ raw+=chunk; if(raw.length>100000) reject(new Error("too large")); });
    req.on("end",()=>{ try { resolve(JSON.parse(raw||"{}")); } catch { reject(new Error("bad json")); } });
    req.on("error",reject);
  });
}
function token(req) { return (req.headers.authorization||"").replace(/^Bearer\s+/i,""); }
function authorized(req) { const t=token(req); return Boolean(t && sessions.has(t)); }
function dashboard(reports, claims) {
  return {
    openReports: reports.filter(r=>r.type==="Lost"&&r.status==="Open").length,
    available: reports.filter(r=>r.type==="Found"&&r.status==="Available").length,
    pendingClaims: claims.filter(c=>c.status==="Pending").length,
    returned: reports.filter(r=>r.type==="Found"&&r.status==="Returned").length
  };
}
const MIME={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png",".txt":"text/plain; charset=utf-8"};

const app=http.createServer(async(req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host}`);
  if(req.method==="OPTIONS"){res.writeHead(204,{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type, Authorization","Access-Control-Allow-Methods":"GET, POST, OPTIONS"});return res.end();}
  try {
    if(req.method==="POST"&&url.pathname==="/api/reports"){
      const r=await body(req);
      if(!r||!["Lost","Found"].includes(r.type)||!r.id||!r.srCode||!r.reporter) return send(res,400,{error:"Invalid report. SR Code is required."});
      const rows=readReports(); if(!rows.some(x=>x.id===r.id)) rows.push(r); write(REPORTS_FILE,rows);
      return send(res,201,{ok:true});
    }
    if(req.method==="GET"&&url.pathname==="/api/public/dashboard"){
      return send(res,200,dashboard(readReports(),readClaims()));
    }
    if(req.method==="GET"&&url.pathname==="/api/public/found"){
      const sr=url.searchParams.get("srCode")||"";
      const rows=readReports().filter(r=>r.type==="Found"&&(r.status==="Available"||r.status==="Returned"));
      const safe=rows.map(r=>({id:r.id,type:r.type,date:r.date,location:r.location,dropoff:r.dropoff,status:r.status,createdAt:r.createdAt,srCode:same(r.srCode,sr)?sr:""}));
      return send(res,200,{reports:safe});
    }
    if(req.method==="GET"&&url.pathname==="/api/public/claims"){
      const sr=(url.searchParams.get("srCode")||"").trim();
      if(!sr) return send(res,400,{error:"SR Code is required"});
      const rows=readClaims().filter(c=>same(c.srCode,sr)).map(c=>({id:c.id,reportId:c.reportId,srCode:c.srCode,name:c.name,contact:c.contact,status:c.status,createdAt:c.createdAt,updatedAt:c.updatedAt}));
      return send(res,200,{claims:rows});
    }
    if(req.method==="POST"&&url.pathname==="/api/claims"){
      const c=await body(req), reports=readReports(), claims=readClaims();
      const r=reports.find(x=>x.id===c.reportId);
      if(!r||r.type!=="Found"||r.status!=="Available") return send(res,409,{error:"This ID is no longer available."});
      if(!same(r.srCode,c.srCode)) return send(res,403,{error:"Your SR Code does not match this ID."});
      if(claims.some(x=>x.reportId===c.reportId&&same(x.srCode,c.srCode)&&x.status!=="Rejected")) return send(res,409,{error:"You already have a claim for this ID."});
      const claim={id:c.id||crypto.randomUUID(),reportId:c.reportId,srCode:c.srCode,name:c.name||"",contact:c.contact||"",status:"Pending",createdAt:new Date().toISOString()};
      claims.push(claim); write(CLAIMS_FILE,claims); return send(res,201,{ok:true,claim});
    }
    if(req.method==="POST"&&url.pathname==="/api/admin/login"){
      const b=await body(req), candidate=crypto.createHash("sha256").update(String(b.password||"").trim()).digest("hex");
      const a=Buffer.from(candidate), expected=Buffer.from(ADMIN_PASSWORD_HASH);
      if(a.length!==expected.length||!crypto.timingSafeEqual(a,expected)) return send(res,401,{error:"Incorrect admin password"});
      const t=crypto.randomBytes(32).toString("hex"); sessions.set(t,Date.now()); return send(res,200,{token:t});
    }
    if(req.method==="GET"&&url.pathname==="/api/admin/reports"){
      if(!authorized(req)) return send(res,401,{error:"Admin login required"});
      return send(res,200,{reports:readReports()});
    }
    if(req.method==="GET"&&url.pathname==="/api/admin/claims"){
      if(!authorized(req)) return send(res,401,{error:"Admin login required"});
      return send(res,200,{claims:readClaims()});
    }
    if(req.method==="POST"&&url.pathname==="/api/admin/update-report"){
      if(!authorized(req)) return send(res,401,{error:"Admin login required"});
      const u=await body(req); if(!u.id||!["Available","Rejected"].includes(u.status)) return send(res,400,{error:"Invalid report update"});
      const rows=readReports(), r=rows.find(x=>x.id===u.id);
      if(!r) return send(res,404,{error:"Report not found"});
      if(r.type!=="Found") return send(res,400,{error:"Only found ID reports can be verified"});
      if(r.status!=="Pending review"&&r.status!==u.status) return send(res,409,{error:`Report is already ${r.status}`});
      r.status=u.status; r.verifiedAt=new Date().toISOString(); write(REPORTS_FILE,rows);
      return send(res,200,{ok:true,report:r});
    }
    if(req.method==="POST"&&url.pathname==="/api/admin/update-claim"){
      if(!authorized(req)) return send(res,401,{error:"Admin login required"});
      const u=await body(req); if(!u.id||!["Approved","Rejected"].includes(u.status)) return send(res,400,{error:"Invalid claim update"});
      const claims=readClaims(), reports=readReports(), c=claims.find(x=>x.id===u.id);
      if(!c) return send(res,404,{error:"Claim not found"});
      if(c.status!=="Pending") return send(res,409,{error:`Claim is already ${c.status}`});
      const r=reports.find(x=>x.id===c.reportId);
      if(u.status==="Approved"){
        if(!r||r.status!=="Available") return send(res,409,{error:"This ID is no longer available."});
        r.status="Returned"; r.returnedAt=new Date().toISOString();
        reports.forEach(x=>{if(x.type==="Lost"&&x.status==="Open"&&same(x.srCode,c.srCode))x.status="Returned";});
        claims.forEach(other=>{if(other.id!==c.id&&other.reportId===r.id&&other.status==="Pending")other.status="Rejected";});
        write(REPORTS_FILE,reports);
      }
      c.status=u.status; c.updatedAt=new Date().toISOString(); write(CLAIMS_FILE,claims);
      return send(res,200,{ok:true,claim:c});
    }
    if(req.method==="POST"&&url.pathname==="/api/admin/logout"){
      sessions.delete(token(req)); return send(res,200,{ok:true});
    }
    let pathname=decodeURIComponent(url.pathname); if(pathname==="/") pathname="/index.html";
    if(pathname.startsWith("/private-data")||["/server.js","/README.txt"].includes(pathname)) return send(res,404,"Not found","text/plain");
    const file=path.resolve(ROOT,"."+pathname);
    if(!file.startsWith(ROOT+path.sep)) return send(res,403,"Forbidden","text/plain");
    fs.readFile(file,(err,data)=>{if(err)return send(res,404,"Not found","text/plain");send(res,200,data,MIME[path.extname(file).toLowerCase()]||"application/octet-stream");});
  } catch(e){ console.error(e); send(res,400,{error:"Bad request"}); }
});
app.on("error",err=>{if(err.code==="EADDRINUSE")console.error(`PORT ${PORT} is already in use. Stop the old IDFind server with Ctrl+C, then run node server.js again.`);else console.error(err);process.exitCode=1;});
app.listen(PORT,"0.0.0.0",()=>{console.log(`IDFind server started from: ${ROOT}`);console.log(`Student: http://localhost:${PORT}/index.html`);console.log(`Admin:   http://localhost:${PORT}/admin.html`);console.log("Demo admin password: admin123");});
