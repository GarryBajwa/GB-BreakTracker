"use strict";
const $=id=>document.getElementById(id), zone="America/Vancouver", key="gb-breaktracker-v1";
function parts(t=Date.now()){return Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(t).map(p=>[p.type,p.value]));}
const presets={wka:[240,840],wkp:[840,1440],wea:[240,960],wep:[960,1680]};function autoShift(t=Date.now()){let p=parts(t),m=+p.hour*60 + +p.minute,d=new Date(Date.UTC(+p.year,+p.month-1,+p.day)),w=d.getUTCDay(),prev=(w+6)%7;if(m<240&&[0,5,6].includes(prev))return "wep";return [0,5,6].includes(w)?(m<960?"wea":"wep"):(m<840?"wka":"wkp");}let automatic=true,selected=autoShift();let bounds=[...presets[selected]];function span(){return bounds[1]-bounds[0];}function recordKey(dt,shift=selected){return shift==="wep"?dt:dt+"_"+shift;}function shiftDate(){let p=parts(),d=new Date(Date.UTC(+p.year,+p.month-1,+p.day));if(bounds[1]>1440&&(+p.hour*60 + +p.minute)<bounds[1]-1440)d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);}
function minute(t){let p=parts(t);return (+p.hour*60 + +p.minute -bounds[0]+1440)%1440;}
function fmt(t){return new Intl.DateTimeFormat("en-US",{timeZone:zone,hour:"numeric",minute:"2-digit"}).format(t);}
const api="https://api.github.com/repos/GarryBajwa/GB-BreakTracker/contents/data.json";
let token=localStorage.getItem("gb-token")||"", store={names:[],shifts:{}}, sha="",busy=false,ready=false;
const view=new URLSearchParams(location.search).get("view"),station=view==="station",adjustment=view==="adjust";
let date=shiftDate();$("date").value=date;
// Legacy records retain their existing keys and employee snapshots.
function roster(d,shift=selected){
  if(Array.isArray(d.rosters?.[shift]))return d.rosters[shift];

  return shift==="wep"?(d.names||[]):[];
}
function initRosters(d){
  d.rosters??={};
  for(const shift of Object.keys(presets))if(!Array.isArray(d.rosters[shift]))d.rosters[shift]=[...roster(d,shift)];
}
function day(){return store.shifts[recordKey(date)]||{people:roster(store).map(name=>({name,breaks:[]}))};}
function active(){return day().people.filter(p=>p.breaks.some(b=>!b.end)).length;}
function msg(s){$("notice").textContent=s;const target=$("adjust-result");if(adjustment&&target){target.textContent=s;}}
function headers(){return {Accept:"application/vnd.github+json",...(token?{Authorization:"Bearer "+token}:{})};}
let retryAfter=0;
async function read(){let res=await fetch(api+"?ref=main",{headers:headers(),cache:"no-store"});if(!res.ok){let body=await res.json().catch(()=>({}));let remaining=res.headers.get("x-ratelimit-remaining"),reset=res.headers.get("x-ratelimit-reset"),retry=res.headers.get("retry-after");if(remaining==="0"&&reset)retryAfter=Number(reset)*1000;else if(retry)retryAfter=Date.now()+Number(retry)*1000;else if(res.status===403)retryAfter=Date.now()+60000;throw Error("GitHub "+res.status+": "+(body.message||res.statusText)+(retryAfter>Date.now()?" · Retry after "+fmt(retryAfter):""));}retryAfter=0;let j=await res.json();return {sha:j.sha,data:JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content),c=>c.charCodeAt(0))))};}
function status(t){$("sync").textContent=t;}
async function refresh(){if(busy||Date.now()<retryAfter)return;busy=true;try{let j=await read();if(j.sha!==sha||!ready){store=j.data;sha=j.sha;ready=true;render();}status("Synced "+fmt(Date.now())+(token?" · Token entered":" · Read only"));}catch(e){status("Sync failed");msg(e.message); }finally{busy=false;}}
async function change(fn){if(!token)return msg("Connect a GitHub token first.");if(busy)return msg("Sync in progress. Please try again.");busy=true;try{for(let attempt=0;attempt<3;attempt++){let j=await read(),d=j.data;fn(d);let bytes=new TextEncoder().encode(JSON.stringify(d,null,2)),encoded=btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(""));let res=await fetch(api,{method:"PUT",headers:{...headers(),"Content-Type":"application/json"},body:JSON.stringify({message:"Update break tracker",content:encoded,sha:j.sha,branch:"main"})});if(res.status===409)continue;if(!res.ok){let body=await res.json().catch(()=>({}));throw Error("GitHub write failed ("+res.status+"): "+(body.message||res.statusText)+(res.status===401||res.status===403?" — check token Contents read/write permission.":""));}let result=await res.json();store=d;sha=result.content.sha;ready=true;msg("Saved to GitHub");status("Saved "+fmt(Date.now()));render();return;}throw Error("Concurrent update; please retry.");}catch(e){status("Save failed");msg(e.message);}finally{busy=false;}}
function ensure(d,dt){initRosters(d);return d.shifts[recordKey(dt)]??={people:roster(d).map(name=>({name,breaks:[]}))};}
function saveRoster(d,people){d.rosters[selected]=people.filter(p=>!p.removed).map(p=>p.name);}
const weekendSlots=[{id:'meal1',duration:30,label:'30 min #1'},{id:'rest',duration:15,label:'15 min'},{id:'meal2',duration:30,label:'30 min #2'}];
const weekdaySlots=[{id:'rest',duration:15,label:'15 min #1'},{id:'meal1',duration:30,label:'30 min'},{id:'rest2',duration:15,label:'15 min #2'}];let slots=selected.startsWith('wk')?weekdaySlots:weekendSlots;
function slotOf(p,b){return b.slot||(b.duration===15?(selected.startsWith("wk")&&p.breaks.filter(x=>x.duration===15).indexOf(b)>0?"rest2":"rest"):(p.breaks.filter(x=>x.duration===30).indexOf(b)===0?"meal1":"meal2"));}
function start(i,d,slot,expected){const pin=prompt('Enter supervisor PIN to start break');if(pin===null)return;if(pin.trim()!==String(3200+65)){msg('Incorrect supervisor PIN. Break not started.');return;}let dt=date;change(data=>{if(dt!==shiftDate()||minute(Date.now())>=span())throw Error("Outside current shift.");let people=ensure(data,dt).people,p=people[i];if(!p||p.removed||p.name!==expected||p.breaks.some(b=>!b.end))throw Error("Employee already on break or not found.");if(p.breaks.some(b=>slotOf(p,b)===slot)||p.breaks.filter(b=>b.duration===d).length>=slots.filter(x=>x.duration===d).length)throw Error("All breaks of this duration already allocated.");if(minute(Date.now())+d>span())throw Error("Break would exceed shift end.");p.breaks.push({start:Date.now(),duration:d,slot,end:null});});}
function finish(i,expected){let dt=date;change(data=>{let p=ensure(data,dt).people[i];if(!p||p.name!==expected)throw Error("Employee list changed. Refresh and retry.");let b=p.breaks.find(b=>!b.end);if(!b)throw Error("No active break.");b.end=Date.now();});}
function rename(i,name,expected){let dt=date;change(data=>{let people=ensure(data,dt).people,p=people[i];if(!p||p.name!==expected)throw Error("Employee list changed. Refresh and retry.");p.name=name;if(dt===shiftDate())saveRoster(data,people);});}
function removeEmployee(i,expected){
  if(!confirm("Remove "+expected+" from this shift's employee list?"))return;
  let dt=date;change(data=>{if(dt!==shiftDate())throw Error("Select the current shift date.");let people=ensure(data,dt).people,p=people[i];if(!p||p.name!==expected)throw Error("Employee list changed. Refresh and retry.");if(p.breaks.length)p.removed=true;else people.splice(i,1);saveRoster(data,people);});
}
function el(tag,text,cls){let e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function button(text,fn,disabled=false){let b=el("button",text);b.onclick=fn;b.disabled=disabled;return b;}

// Current-shift-only time correction; stored timestamps are absolute milliseconds.
function shiftTime(dt,value,windowBounds=bounds){
  if(!/^\d{2}:\d{2}(:\d{2})?$/.test(value))throw Error("Enter a valid time.");
  let [h,m,sec=0]=value.split(":").map(Number);
  if(h>23||m>59||sec>59)throw Error("Enter a valid time.");
  let n=h*60+m+sec/60;
  if(n<windowBounds[0]&&windowBounds[1]>=1440)n+=1440;
  if(n<windowBounds[0]||n>windowBounds[1])throw Error("Time must be within this shift.");
  const wall=Date.parse(dt+"T00:00:00Z")+Math.round(n*60000);
  const candidates=new Set();
  for(const sample of [wall-86400000,wall,wall+86400000]){
    const p=parts(sample),offset=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)-sample;
    const t=wall-offset,q=parts(t);
    if(Date.UTC(+q.year,+q.month-1,+q.day,+q.hour,+q.minute,+q.second)===wall)candidates.add(t);
  }
  if(candidates.size!==1)throw Error("This clock time is ambiguous or does not exist due to a daylight-saving change.");
  return [...candidates][0];
}
function timeInputValue(t){if(t==null)return "";let p=parts(t);return p.hour+":"+p.minute+":"+p.second;}
function sameWall(value,t){const displayed=timeInputValue(t);return value===displayed||value===displayed.slice(0,5)||value+":00"===displayed;}
function exactClock(t){const p=parts(t);return p.year+"-"+p.month+"-"+p.day+" "+p.hour+":"+p.minute+":"+p.second;}
function validateAdjustmentTimes(start,end,now=Date.now()){
  if(start>now)throw Error("Start "+exactClock(start)+" is in the future. Current Vancouver time: "+exactClock(now)+". Check AM/PM.");
  if(end!==null&&end>now)throw Error("Return "+exactClock(end)+" is in the future. Current Vancouver time: "+exactClock(now)+". Check AM/PM or leave return blank if still on break.");
  if(end!==null&&end<=start)throw Error("Return "+exactClock(end)+" must be later than start "+exactClock(start)+". Check both times and AM/PM.");
}
function correctionTimes(dt,prior,startValue,endValue){
  return {start:prior&&sameWall(startValue,prior.start)?prior.start:shiftTime(dt,startValue),end:endValue?(prior?.end&&sameWall(endValue,prior.end)?prior.end:shiftTime(dt,endValue)):null};
}
function currentAdjustment(dt,shift,now=Date.now()){return shift===autoShift(now)&&dt===shiftDate()&&minute(now)<span();}
function recordSignature(b){return b?JSON.stringify([b.start,b.end??null,b.duration,b.slot??null]):"";}
function applyAdjustment(data,request,now=Date.now()){
  const {dt,shift,index,expected,slotId,signature,startValue,endValue}=request;
  if(!currentAdjustment(dt,shift,now)||shift!==selected)throw Error("The current shift changed. Reload the adjustment page.");
  let p=ensure(data,dt).people[index],slot=slots.find(x=>x.id===slotId);
  if(!p||p.name!==expected||!slot)throw Error("Employee or break type changed. Reload and retry.");
  let matches=p.breaks.filter(b=>slotOf(p,b)===slotId);
  if(matches.length>1)throw Error("Multiple records match this break. No changes saved.");
  let prior=matches[0];
  if(recordSignature(prior)!==signature)throw Error("This break was updated elsewhere. Reload before editing.");
  if(!prior&&p.removed)throw Error("Cannot add a break for a removed employee.");
  // Retain original seconds/milliseconds when the displayed value was not changed.
  const {start,end}=correctionTimes(dt,prior,startValue,endValue);
  validateAdjustmentTimes(start,end,now);
  if(prior?.end&&end===null)throw Error("A completed break requires an end time.");
  if(p.breaks.some(b=>b!==prior&&start<(b.end??Infinity)&&b.start<(end??Infinity)))throw Error("This overlaps another break for this employee.");
  if(!prior&&p.breaks.filter(b=>b.duration===slot.duration).length>=slots.filter(x=>x.duration===slot.duration).length)throw Error("All breaks of this duration are already recorded.");
  if(prior&&prior.start===start&&(prior.end??null)===end)throw Error("No time changes to save.");
  const before=prior?{start:prior.start,end:prior.end??null,duration:prior.duration,slot:prior.slot??null}:null;
  const after={start,end,duration:prior?.duration??slot.duration,slot:slotId};
  const event={at:now,before,after:{...after}};
  if(prior){Object.assign(prior,after);(prior.adjustments??=[]).push(event);}
  else p.breaks.push({...after,adjustments:[event]});
}
let adjustDraft=false,adjustKey="",adjustEmployee="",adjustSlot="";
function renderAdjustment(){
  const root=$("adjustment"),k=recordKey(date);
  if(adjustDraft&&adjustKey===k)return;
  if(adjustKey!==k){adjustEmployee="";adjustSlot="";adjustDraft=false;}
  adjustKey=k;root.replaceChildren();$("summary").replaceChildren();
  const names={wka:"Weekday AM",wkp:"Weekday PM",wea:"Weekend AM",wep:"Weekend PM"};
  root.append(el("h2",names[selected]+" · "+date));root.append(el("p","Local time: "+exactClock(Date.now())+" (Vancouver). Enter actual start and return; double-check AM/PM."));if(bounds[1]>1440)root.append(el("p","After-midnight times belong to the next calendar day of this shift."));
  if(!ready){root.append(el("p","Loading current shift…"));return;}
  if(!currentAdjustment(date,selected)){root.append(el("p","No shift is currently in progress."));return;}
  const people=day().people;
  const employee=el("select"),slotSelect=el("select");
  function option(select,value,label){let o=el("option",label);o.value=value;select.append(o);}
  option(employee,"","Select employee");
  people.forEach((p,i)=>{if(!p.removed||p.breaks.length)option(employee,String(i),p.name+(p.removed?" (removed)":""));});
  if(!people.some(p=>!p.removed||p.breaks.length)){root.append(el("p","No employees configured for this shift."));return;}
  if([...employee.options].some(o=>o.value===adjustEmployee))employee.value=adjustEmployee;
  const p=employee.value===""?null:people[Number(employee.value)];
  option(slotSelect,"","Select break");
  if(p)for(const slot of slots){const b=p.breaks.find(x=>slotOf(p,x)===slot.id);if(!p.removed||b)option(slotSelect,slot.id,slot.label+" — "+(!b?"Not started":b.end?"Completed":"On break"));}
  if([...slotSelect.options].some(o=>o.value===adjustSlot))slotSelect.value=adjustSlot;
  const fields=el("div",undefined,"adjust-fields");
  function field(label,input){const l=el("label",label);l.append(input);fields.append(l);}
  field("Employee",employee);field("Break type",slotSelect);root.append(fields);
  employee.onchange=()=>{adjustEmployee=employee.value;adjustSlot="";adjustDraft=false;renderAdjustment();};
  slotSelect.onchange=()=>{adjustSlot=slotSelect.value;adjustDraft=false;renderAdjustment();};
  if(!p||!slotSelect.value)return;
  const slot=slots.find(x=>x.id===slotSelect.value),b=p.breaks.find(x=>slotOf(p,x)===slot.id);
  root.append(el("p",b?"Recorded: "+fmt(b.start)+" – "+(b.end?fmt(b.end):"still on break"):"No break recorded. Enter the actual start time."));
  const startInput=el("input"),endInput=el("input");
  for(const input of [startInput,endInput]){input.type="time";input.step="60";input.onfocus=()=>{adjustDraft=true;};input.oninput=()=>{adjustDraft=true;};}
  startInput.value=timeInputValue(b?.start).slice(0,5);endInput.value=timeInputValue(b?.end).slice(0,5);
  field("Actual start",startInput);field("Actual return (leave blank if still on break)",endInput);
  const preview=el("p");root.append(preview);
  function updatePreview(){
    try{
      if(!startInput.value){preview.textContent="";return;}
      const {start,end}=correctionTimes(date,b,startInput.value,endInput.value);
      validateAdjustmentTimes(start,end);
      const elapsed=Math.floor(((end??Date.now())-start)/1000),over=Math.max(0,elapsed-slot.duration*60);
      preview.textContent="Start: "+exactClock(start)+" · Return: "+(end===null?"still on break":exactClock(end))+" · Elapsed: "+Math.floor(elapsed/60)+"m "+elapsed%60+"s · Overdue: "+Math.floor(over/60)+"m "+over%60+"s";
    }catch(e){preview.textContent=e.message;}
  }
  for(const input of [startInput,endInput])input.addEventListener("input",updatePreview);
  updatePreview();
  const actions=el("div",undefined,"adjust-actions");
  const result=el("p");result.id="adjust-result";result.setAttribute("role","status");result.textContent=$("notice").textContent;let saving=false;
  actions.append(button("Save adjustment",async()=>{
    if(!token){msg("Connect a GitHub token first.");return;}
    if(saving)return;
    if(!startInput.value){msg("Enter the actual start time.");return;}
    try{const {start,end}=correctionTimes(date,b,startInput.value,endInput.value);validateAdjustmentTimes(start,end);if(b?.end&&end===null)throw Error("Enter the actual return time for a completed break.");}catch(e){msg(e.message);return;}
    const pin=prompt("Enter supervisor PIN to save adjustment");
    if(pin===null)return;if(pin.trim()!==String(3200+65)){msg("Incorrect supervisor PIN.");return;}
    const request={dt:date,shift:selected,index:Number(employee.value),expected:p.name,slotId:slot.id,signature:recordSignature(b),startValue:startInput.value,endValue:endInput.value};
    saving=true;adjustDraft=true;msg("Saving adjustment…");
    try{for(let n=0;busy&&n<50;n++)await new Promise(resolve=>setTimeout(resolve,100));if(busy){msg("GitHub is still syncing. Please try again.");return;}await change(data=>{applyAdjustment(data,request);adjustDraft=false;});}finally{saving=false;}
  }),button("Reload / discard edits",()=>{adjustDraft=false;renderAdjustment();refresh();}));
  root.append(actions,result);
  if(b?.adjustments?.length){const details=el("details"),title=el("summary","Adjustment history ("+b.adjustments.length+")");details.append(title);for(const a of b.adjustments){const show=x=>x?fmt(x.start)+" – "+(x.end?fmt(x.end):"open"):"not recorded";details.append(el("p",new Date(a.at).toLocaleString("en-US",{timeZone:zone})+": "+show(a.before)+" → "+show(a.after)));}root.append(details);}
}

function render(){if(adjustment){renderAdjustment();return;}if(station){renderStation();return;}let people=day().people, live=date===shiftDate()&&minute(Date.now())<span();$("summary").replaceChildren(el("strong","Employees: "+people.filter(p=>!p.removed||date!==shiftDate()).length),el("strong","On break: "+active()),el("strong","Completed: "+people.reduce((n,p)=>n+p.breaks.filter(b=>b.end).length,0)+"/"+people.length*3));$("rows").replaceChildren();if(!people.some(p=>!p.removed||date!==shiftDate()||p.breaks.some(b=>!b.end))){let row=el("tr"),cell=el("td",ready?"No employees configured for this shift. Use Add employee to set up the roster.":"Loading employees…");cell.colSpan=3;row.append(cell);$("rows").append(row);}people.forEach((p,i)=>{if(p.removed&&date===shiftDate()&&!p.breaks.some(b=>!b.end))return;let tr=el("tr"),name=el("td"),input=el("input");input.value=p.name;input.setAttribute("aria-label","Employee name");input.readOnly=true;input.onclick=()=>{let n=prompt("Edit employee alias",p.name);if(n&&n.trim())rename(i,n.trim(),p.name);};name.append(input);if(date===shiftDate()&&!p.removed){let remove=button("Remove",()=>removeEmployee(i,p.name),!token);remove.style.cssText="font-size:11px;padding:3px 6px;display:block;margin-top:4px";name.append(remove);}let cell=el("td"),track=el("div",undefined,"timeline");for(let b of p.breaks){let bar=el("div",b.duration+"m","bar done"),extra=el("div","","bar active");bar.dataset.breakStart=b.start;bar.dataset.breakDuration=b.duration;bar.dataset.breakEnd=b.end||"";extra.style.borderRadius="0 4px 4px 0";track.append(bar,extra);paintBreak(bar);}if(live){let line=el("div",undefined,"now");line.style.left=minute(Date.now())/ (span()/100)+"%";track.append(line);}cell.append(track);let actions=el("td",undefined,"actions"),b=p.breaks.find(b=>!b.end);for(let slot of slots){let record=p.breaks.find(x=>slotOf(p,x)===slot.id),btn;if(record?.end){btn=button(slot.label+" ✓",()=>{},true);btn.className="green";let over=Math.max(0,Math.floor((record.end-record.start)/1000-record.duration*60));if(over>0){let label=Math.floor(over/60)+":"+String(over%60).padStart(2,"0");btn.textContent+=" +"+label;btn.className="red";}btn.title=fmt(record.start)+" – "+fmt(record.end);}else if(record){btn=button(slot.label+" · Finish",()=>finish(i,p.name));btn.className="red";let timer=el("span","","timer");timer.dataset.start=record.start;timer.dataset.duration=record.duration;actions.append(timer);}else{btn=button(slot.label,()=>start(i,slot.duration,slot.id,p.name),!live||!!b||!!p.removed);}actions.append(btn);}tr.append(name,cell,actions);$("rows").append(tr);});tick();}
function renderStation(){date=shiftDate();$("date").value=date;const people=day().people;const root=$("station");root.replaceChildren();let count=0;people.forEach((p,i)=>{let b=p.breaks.find(x=>!x.end);if(!b)return;count++;let card=el("article",undefined,"station-card"),timer=el("div","","timer");timer.dataset.start=b.start;timer.dataset.duration=b.duration;card.append(el("h2",p.name),el("p",slots.find(x=>x.id===slotOf(p,b))?.label||b.duration+" min"),timer,button("End Break",()=>{let dt=date;change(data=>{let record=data.shifts[recordKey(dt)]?.people[i]?.breaks.find(x=>x.start===b.start&&!x.end);if(!record)throw Error("Break already ended or changed.");record.end=Date.now();});},!token));root.append(card);});$("summary").textContent=count+" employees on break";if(!count)root.append(el("p",ready?"No employees currently on break.":"Loading breaks…"));tick();}
function paintBreak(bar){const start=+bar.dataset.breakStart,duration=+bar.dataset.breakDuration,end=+bar.dataset.breakEnd||Date.now(),p=parts(start),offset=minute(start)+Number(p.second)/60,elapsed=Math.max(0,(end-start)/60000),normal=Math.min(duration,elapsed),over=Math.max(0,elapsed-duration),extra=bar.nextElementSibling;function segment(e,left,width){const visible=Math.max(0,Math.min(span()-left,width));e.style.left=Math.min(100,left/ (span()/100))+"%";e.style.width=visible/ (span()/100)+"%";e.style.display=visible>0?"":"none";}segment(bar,offset,normal);segment(extra,offset+duration,over);bar.style.borderRadius=over>0?"4px 0 0 4px":"4px";const seconds=Math.floor(over*60),label=Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");extra.textContent="+"+label;extra.title="Overdue: "+label;bar.title=fmt(start)+" – "+(bar.dataset.breakEnd?fmt(end):"ongoing")+" · Overdue: "+label;}
function tick(){if(automatic&&!busy){let next=autoShift();if(next!==selected){selected=next;bounds=[...presets[selected]];slots=selected.startsWith("wk")?weekdaySlots:weekendSlots;date=shiftDate();$("date").value=date;setFields();render();return;}if(date!==shiftDate()){date=shiftDate();$("date").value=date;render();return;}}document.querySelectorAll("[data-break-start]").forEach(paintBreak);if(station&&date!==shiftDate()){date=shiftDate();renderStation();return;}$("clock").textContent=fmt(Date.now());document.querySelectorAll(".timer").forEach(e=>{let s=Math.ceil(+e.dataset.duration*60-(Date.now()-+e.dataset.start)/1000),a=Math.abs(s);e.classList.toggle("overdue",s<0);e.closest(".station-card")?.classList.toggle("overdue-card",s<0);e.textContent=(s<0?"Overdue ":"")+Math.floor(a/60)+":"+String(a%60).padStart(2,"0")+" ";});document.querySelectorAll(".now").forEach(e=>e.style.left=Math.min(100,minute(Date.now())/ (span()/100))+"%");}
let hr=el("tr"),h=el("th","Employee"),t=el("th"),hours=el("div",undefined,"hours");t.append(hours);hr.append(h,t,el("th","Break controls"));$("head").append(hr);
function drawHours(){hours.replaceChildren();let n=Math.ceil(span()/60);for(let i=0;i<=n;i++){let m=(bounds[0]+Math.min(i*60,span()))%1440,h=Math.floor(m/60);let label=el("span",(h%12||12)+(m%60?":"+String(m%60).padStart(2,"0"):"")+(h>=12?"p":"a"));label.style.position="absolute";label.style.left=(Math.min(i*60,span())/span()*100)+"%";label.style.transform="translateX(-50%)";hours.append(label);}hours.style.position="relative";hours.style.height="18px";}function timeValue(m){return String(Math.floor(m%1440/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");}function setFields(){$("shift").value=selected;$("from").value=timeValue(bounds[0]);$("to").value=timeValue(bounds[1]);drawHours();}function switchShift(){if(busy){msg("Sync in progress. Please retry.");setFields();return;}automatic=false;$("auto").checked=false;selected=$("shift").value;bounds=[...presets[selected]];slots=selected.startsWith("wk")?weekdaySlots:weekendSlots;date=shiftDate();$("date").value=date;setFields();render();} $("shift").onchange=switchShift;function customHours(){if(busy){setFields();return;}let parse=v=>{let [h,m]=v.split(":").map(Number);return h*60+m;};let a=parse($("from").value),b=parse($("to").value);if(!Number.isFinite(a)||!Number.isFinite(b)||a===b){msg("Select different start and end times.");setFields();return;}if(b<a)b+=1440;automatic=false;$("auto").checked=false;bounds=[a,b];date=shiftDate();$("date").value=date;drawHours();render();} $("from").onchange=customHours;$("to").onchange=customHours;$("auto").onchange=()=>{if(busy){$("auto").checked=automatic;return;}automatic=$("auto").checked;if(automatic){selected=autoShift();bounds=[...presets[selected]];slots=selected.startsWith("wk")?weekdaySlots:weekendSlots;date=shiftDate();$("date").value=date;setFields();render();}};setFields();
$("date").onchange=()=>{if(busy){$("date").value=date;return;}if($("date").value){automatic=false;$("auto").checked=false;date=$("date").value;render();}};$("today").onclick=()=>{if(busy)return;automatic=true;$("auto").checked=true;selected=autoShift();bounds=[...presets[selected]];slots=selected.startsWith("wk")?weekdaySlots:weekendSlots;setFields();date=shiftDate();$("date").value=date;render();};$("add").onclick=()=>{let n=prompt("Employee alias");if(!n||!n.trim())return;let dt=date;change(data=>{let p=ensure(data,dt).people;let old=p.find(x=>x.removed&&x.name===n.trim());if(old)delete old.removed;else p.push({name:n.trim(),breaks:[]});if(dt===shiftDate())saveRoster(data,p);});};let connect=button("Connect / change token",()=>{let n=prompt("GitHub fine-grained token (blank to disconnect)",token?"":"");if(n===null)return;token=n.trim();if(token)localStorage.setItem("gb-token",token);else localStorage.removeItem("gb-token");sha="";retryAfter=0;refresh();});$("add").after(connect);let sync=el("strong","Connecting…");sync.id="sync";connect.after(sync);if(adjustment){document.body.classList.add("adjust-mode");$("adjustment").hidden=false;document.querySelector("h1").textContent="Time Adjustment";}if(station){document.body.classList.add("station-mode");$("station").hidden=false;document.querySelector("h1").textContent="Employee Break Station";}render();refresh();let lastPoll=Date.now();setInterval(()=>{if(Date.now()-lastPoll>=(token?15000:120000)){lastPoll=Date.now();refresh();}},1000);window.addEventListener("focus",refresh);setInterval(tick,1000);