/* Local workflow only. SHA-256 detects accidental changes; never identity or e-signature. */
(function(root){
"use strict";
const SCHEMA="legalaipay.local-review.v1", TOOL="dpia", MAX=2*1024*1024, MAX_REVISIONS=100;
const decisions=["returned","approved_with_conditions","approved"];
const clone=x=>JSON.parse(JSON.stringify(x));
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
const fail=m=>{throw new Error(m)};
function checkTree(x,depth=0){if(depth>25)fail("Too deeply nested"); if(x===null||typeof x==="string"||typeof x==="boolean")return; if(typeof x==="number"){if(!Number.isFinite(x))fail("Invalid number");return;}if(Array.isArray(x)){if(x.length>10000)fail("Too many items");x.forEach(y=>checkTree(y,depth+1));return;}if(!obj(x))fail("Invalid JSON value");for(const k of Object.keys(x)){if(["__proto__","constructor","prototype"].includes(k))fail("Unsafe key");checkTree(x[k],depth+1)}}
function canonical(x){if(x===null||typeof x!=="object")return JSON.stringify(x);if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";return "{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+canonical(x[k])).join(",")+"}"}
async function digest(x){if(!root.crypto||!root.crypto.subtle)fail("SHA-256 requires a secure browser context (HTTPS or localhost).");let bytes=new TextEncoder().encode(canonical(x));let result=await root.crypto.subtle.digest("SHA-256",bytes);return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,"0")).join("")}
const text=(x,max=200000)=>typeof x==="string"&&x.length<=max;
const required=(x,max=200000)=>text(x,max)&&x.trim().length>0;
const sameDeclaredName=(a,b)=>a.trim().toLowerCase()===b.trim().toLowerCase();
const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&!isNaN(Date.parse(x));
const sha=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
function exact(o,keys,opt=[]){return obj(o)&&keys.every(k=>own(o,k))&&Object.keys(o).every(k=>keys.includes(k)||opt.includes(k))}
const groups={
meta:{id:"nullable",ref_no:"string",owner:"string",dpo:"string",status:"string",saved_at:"nullable",type:"string"},
scope:{status:"string",operation:"string",means:"string",retention:"string",allParties:"boolean",noUpstream:"boolean"},
screen:{large_scale:"boolean",special_data:"boolean",systematic_monitoring:"boolean",automated_decision:"boolean",vulnerable_people:"boolean",innovative:"boolean",transfer:"boolean",matching:"boolean",prevents_right:"boolean"},
facts:{project:"string",description:"string",systems:"string",stage:"string",prior_ref:"string"},
lawful:{purpose:"string",legal_basis:"string",special_basis:"string",retention:"string",notice:"string"},
flow:{data:"string",subjects:"string",source:"string",recipients:"string",vendors:"string",cross_border:"boolean",transfer_mechanism:"string"},
necessity:{specific:"boolean",minimised:"boolean",less_intrusive:"boolean",accuracy:"boolean",storage:"boolean",justification:"string"},
safeguards:{access:"boolean",encryption:"boolean",logging:"boolean",rights:"boolean",dpo_consulted:"boolean",subject_consulted:"boolean",details:"string"},
decision:{outcome:"string",dpo_opinion:"string",actions:"string",signed_by:"string",signed_at:"string"}
};
function validateSnapshot(s){if(!exact(s,[...Object.keys(groups),"risks"],["assessment"]))fail("Invalid DPIA snapshot");for(const [group,shape] of Object.entries(groups)){if(!exact(s[group],Object.keys(shape)))fail("Invalid DPIA section: "+group);for(const [k,type] of Object.entries(shape)){const v=s[group][k];if(type==="nullable"?(v!==null&&!text(v)):type==="string"?!text(v):typeof v!==type)fail("Invalid DPIA field: "+group+"."+k)}}
if(s.meta.type!=="dpia"||!["unknown","personal","recipient","nonpersonal"].includes(s.scope.status))fail("Invalid DPIA data scope");
if(!Array.isArray(s.risks)||s.risks.length>300||s.risks.some(r=>!exact(r,["harm","likelihood","severity","controls"])||!text(r.harm)||!text(r.controls)||![1,2,3,4,5].includes(r.likelihood)||![1,2,3,4,5].includes(r.severity)))fail("Invalid risk register");
if(own(s,"assessment")&&!obj(s.assessment))fail("Invalid assessment");
}
const subPayload=(p,r,prev)=>({schema:p.schema,tool:p.tool,id:p.id,revision:r.revision,author:r.author,submittedAt:r.submittedAt,snapshot:r.snapshot,previousReviewDigest:prev?prev.review.digest:null});
const reviewPayload=(p,r,v)=>({schema:p.schema,tool:p.tool,id:p.id,revision:r.revision,submissionDigest:r.digest,reviewer:v.reviewer,decision:v.decision,opinion:v.opinion,actions:v.actions,reviewedAt:v.reviewedAt,...(own(v,"details")?{details:v.details}:{})});
function size(p){if(new TextEncoder().encode(JSON.stringify(p,null,2)).length>MAX)fail("Handoff package exceeds 2 MB");}
function base(){if(!root.crypto||!root.crypto.getRandomValues)fail("Secure browser required");return {schema:SCHEMA,tool:TOOL,id:"dpia-"+Array.from(root.crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join(""),status:"submitted",revisions:[]}}
async function validate(input){
  checkTree(input);size(input);
  if(!exact(input,["schema","tool","id","status","revisions"])||input.schema!==SCHEMA||input.tool!==TOOL||!/^dpia-[0-9a-f]{32}$/.test(input.id)||!Array.isArray(input.revisions)||!input.revisions.length||input.revisions.length>MAX_REVISIONS)fail("Not a valid DPIA local-review package");
  const p=clone(input);
  for(let i=0;i<p.revisions.length;i++){
    const r=p.revisions[i],prev=p.revisions[i-1];
    if(!exact(r,["revision","author","submittedAt","snapshot","digest","review"])||r.revision!==i+1||!required(r.author,200)||!date(r.submittedAt)||!sha(r.digest))fail("Invalid submission metadata");
    if(prev&&(!prev.review||prev.review.decision!=="returned"||Date.parse(r.submittedAt)<Date.parse(prev.review.reviewedAt)))fail("Invalid revision sequence");
    validateSnapshot(r.snapshot);
    if(await digest(subPayload(p,r,prev))!==r.digest)fail("Submission hash mismatch: altered package");
    if(r.review!==null){const v=r.review;if(!exact(v,["reviewer","decision","opinion","actions","reviewedAt","digest"],["details"])||!required(v.reviewer,200)||!decisions.includes(v.decision)||!required(v.opinion)||!text(v.actions)||((v.decision==="returned"||v.decision==="approved_with_conditions")&&!required(v.actions))||!date(v.reviewedAt)||Date.parse(v.reviewedAt)<Date.parse(r.submittedAt)||!sha(v.digest))fail("Invalid review record");if(sameDeclaredName(v.reviewer,r.author))fail("Declared reviewer must be different from declared business author");if(await digest(reviewPayload(p,r,v))!==v.digest)fail("Review hash mismatch: altered package")}
  }
  const last=p.revisions[p.revisions.length-1];if(p.status!==(last.review?last.review.decision:"submitted"))fail("Package status does not match review");
  return p;
}
async function submit(previous,snapshot,author){
  if(!required(author,200))fail("Business author name is required");
  let p=previous?await validate(previous):base();
  if(previous&&p.status!=="returned")fail("Only a returned package can start a new revision");
  if(p.revisions.length>=MAX_REVISIONS)fail("Maximum revision history reached");
  const prev=p.revisions[p.revisions.length-1];
  checkTree(snapshot);validateSnapshot(snapshot);
  const time=new Date().toISOString();if(prev&&Date.parse(time)<Date.parse(prev.review.reviewedAt))fail("Local clock is behind the previous review");
  const r={revision:p.revisions.length+1,author:author.trim(),submittedAt:time,snapshot:clone(snapshot),digest:"",review:null};r.digest=await digest(subPayload(p,r,prev));p.revisions.push(r);p.status="submitted";size(p);return p;
}
async function review(packageInput,fields){
 const p=await validate(packageInput);if(p.status!=="submitted")fail("Only a submitted revision can be reviewed");
 if(!required(fields.reviewer,200)||!decisions.includes(fields.decision)||!required(fields.opinion)||!text(fields.actions)||((fields.decision==="returned"||fields.decision==="approved_with_conditions")&&!required(fields.actions)))fail("Reviewer name, advice and applicable conditions/actions are required");
 const r=p.revisions[p.revisions.length-1],time=new Date().toISOString();if(sameDeclaredName(fields.reviewer,r.author))fail("Declared reviewer must be different from declared business author");if(Date.parse(time)<Date.parse(r.submittedAt))fail("Local clock is behind the submission");
 const v={reviewer:fields.reviewer.trim(),decision:fields.decision,opinion:fields.opinion.trim(),actions:fields.actions.trim(),reviewedAt:time,digest:""};
 if(fields.details!==undefined){checkTree(fields.details);v.details=clone(fields.details)}
 v.digest=await digest(reviewPayload(p,r,v));r.review=v;p.status=v.decision;size(p);return p;
}
const api={SCHEMA,TOOL,MAX,canonical,validate,submit,review,clone};
if(typeof module==="object"&&module.exports)module.exports=api;else root.LegalAIPayLocalReview=api;
})(globalThis);
