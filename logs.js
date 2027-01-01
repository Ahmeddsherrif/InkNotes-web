import { Bus } from './events.js';
import { Log } from './log.js';
import { Health } from './health.js';
import { Sync } from './sync.js';
import { Ink } from './ink.js';
import { Inbox } from './inbox.js';
import { Account } from './account.js';
/* logs.js: Activity log page and Settings dialog (same as Sync Hub). */
(()=>{
const $=s=>document.querySelector(s);
const IC={
  sliders:'<path d="M4 6h9"/><path d="M17 6h3"/><circle cx="15" cy="6" r="2"/><path d="M4 12h3"/><path d="M11 12h9"/><circle cx="9" cy="12" r="2"/><path d="M4 18h11"/><path d="M19 18h1"/><circle cx="17" cy="18" r="2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert:'<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  panel:'<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M9.5 4v16"/>',
  more:'<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  wand:'<path d="m15 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z"/><path d="m4 20 11-11"/><path d="M18 14l.6 1.4L20 16l-1.4.6L18 18l-.6-1.4L16 16l1.4-.6Z"/>',
  tune:'<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h2"/><path d="M10 17h10"/><circle cx="8" cy="17" r="2"/>',
  term:'<path d="m5 8 4 4-4 4"/><path d="M12 17h7"/>',
  fold:'<path d="m7 5 5 5 5-5"/><path d="m7 19 5-5 5 5"/>',
  unfold:'<path d="m7 9 5-5 5 5"/><path d="m7 15 5 5 5-5"/>',
  copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  pin:'<path d="M12 17v5"/><path d="M9 3h6l-1 7 3 3v2H7v-2l3-3Z"/>',
  dl:'<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  code:'<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m14 5-4 14"/>',
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  sync:'<path d="M21 12a9 9 0 0 0-15.5-6.2L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.2L21 16"/><path d="M16 16h5v5"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  paste:'<path d="M9 4h6v3H9z"/><path d="M15 5.5h2a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2h2"/>',
  upload:'<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  plus:'<path d="M12 5v14"/><path d="M5 12h14"/>',
  expand:'<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  hub:'<path d="M4 4h16v10h-4l-2 3h-4l-2-3H4Z"/><path d="M4 18v2h16v-2"/>',
  drive:'<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.5 4.5 0 0 1-.5 9.5Z"/>',
  fsync:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9.5 14.5a3 3 0 0 1 5-1.2l.5.7"/><path d="M15 11.5V14h-2.5"/>',
  text:'<path d="M5 6h14"/><path d="M5 12h14"/><path d="M5 18h9"/>',
  image:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="m21 16-5-5-8 8"/>',
  file:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  tray:'<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6Z"/>',
  chev:'<path d="m9 6 6 6-6 6"/>',
  archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
  back:'<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  trash:'<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="m6 7 1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  page:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
  rich:'<path d="M4 5h16v11H10l-4 4v-4H4Z"/><path d="M8 9h8"/><path d="M8 12h5"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  up:'<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  pause:'<path d="M7 4h3v16H7z"/><path d="M14 4h3v16h-3z"/>',
  play:'<path d="m8 5 12 7-12 7z"/>',
  eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:'<path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a15.7 15.7 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.6 8.5 2 12 2 12s3.5 7 10 7c1.2 0 2.3-.2 3.3-.6"/>',
  group:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  sort:'<path d="M7 4v16"/><path d="m3 16 4 4 4-4"/><path d="M17 20V4"/><path d="m13 8 4-4 4 4"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  power:'<path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/>',
  keys:'<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/>',
  monitor:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  palette:'<path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.4-3.4 1.8 1.8 0 0 1 1.3-3.1H18a3 3 0 0 0 3-3A8.5 8.5 0 0 0 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
};
const TI={text:'text',image:'image',file:'file',rich:'rich',page:'page',link:'link'};
/* Inbox: the default hub. Always exists, can't be deleted, renamed or archived. Every other hub is a normal, user-made hub. */
const INBOX='Inbox';
const DEFAULT_HUBS=[INBOX];
const DEFAULT_COLORS={'Inbox':'#5a7cf0'};
const isInbox=c=>c===INBOX,isDefaultHub=c=>DEFAULT_HUBS.includes(c);
function normCats(cats){return[...DEFAULT_HUBS,...(cats||[]).filter(c=>!isDefaultHub(c))]}
const HI=()=>S.items.filter(i=>i.type!=='page');   // old Pages (from earlier versions) are ignored; a Hub is what used to be a category
const TL={text:'Text',image:'Image',file:'File'};
const HUB_COLOR_PALETTE=[['Blue','#5a7cf0'],['Pink','#e0489a'],['Green','#22a45d'],['Orange','#e08a14'],['Purple','#8b5cf6'],['Teal','#14a3b8'],['Red','#d6453d'],['Slate','#7a8aa0']];
const HUBCOL=HUB_COLOR_PALETTE.map(([,color])=>color);
const HUB_COLOR_KEY='sh_hub_colors';
const HUB_CUSTOM_COLORS=(()=>{
  try{
    const saved=JSON.parse(localStorage.getItem(HUB_COLOR_KEY)||'{}');
    return Object.fromEntries(Object.entries(saved).filter(([,color])=>typeof color==='string'&&/^#[\da-f]{6}$/i.test(color)));
  }catch(e){return{}}
})();
const catColor=c=>{if(HUB_CUSTOM_COLORS[c])return HUB_CUSTOM_COLORS[c];if(DEFAULT_COLORS[c])return DEFAULT_COLORS[c];const i=S.cats.indexOf(c);if(i>-1)return HUBCOL[i%HUBCOL.length];let h=7;for(const ch of c)h=(h*33+ch.charCodeAt(0))>>>0;return HUBCOL[h%HUBCOL.length]};   // each hub gets its own colour
function saveHubColors(){localStorage.setItem(HUB_COLOR_KEY,JSON.stringify(HUB_CUSTOM_COLORS))}
function moveHubColor(from,to){window.moveHubPic&&moveHubPic(from,to);const color=HUB_CUSTOM_COLORS[from];if(!color)return;delete HUB_CUSTOM_COLORS[from];HUB_CUSTOM_COLORS[to]=color;saveHubColors()}
function setHubColor(c,color){if(!/^#[\da-f]{6}$/i.test(color))return;HUB_CUSTOM_COLORS[c]=color.toLowerCase();saveHubColors();render()}
const icon=(n,s=16)=>{const w=document.createElement('span');w.className='ic';w.innerHTML=`<svg viewBox="0 0 24 24" width="${s}" height="${s}" style="width:${s}px;height:${s}px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[n]||''}</svg>`;return w};
function el(t,a={},...k){const e=document.createElement(t);for(const[x,v]of Object.entries(a)){if(x==='class')e.className=v;else if(x.startsWith('on'))e.addEventListener(x.slice(2),v);else if(v!==false&&v!=null)e.setAttribute(x,v)}k.flat().forEach(c=>c!=null&&c!==false&&e.append(c));return e}
let toastTimer=0;
function toast(m,ok){if(!ok)Log.warn(String(m),'app');let t=$('#toast');if(!t){t=el('div',{id:'toast',role:'status'});document.body.append(t)}(document.querySelector('dialog[open]')||document.fullscreenElement||document.body).append(t);t.textContent=m;t.className='show';clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.className=''},ok?1500:2800)}
function ask({title,msg,ok='OK'}){const d=$('#dlg'),input=d.querySelector('input');d.querySelector('p').textContent=title+'\n'+msg;input.hidden=true;d.returnValue='';d.showModal();return new Promise(res=>d.addEventListener('close',()=>res(d.returnValue==='ok'),{once:true}))}
function triggerDownload(blob,name){const a=el('a',{href:URL.createObjectURL(blob),download:name});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)}
const stamp=()=>new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
const desk={readLogs:n=>Log.read(n),clearLogs:()=>Log.clear(),openLogFolder:()=>window.logFiles.openFolder(),clipWrite:({text})=>navigator.clipboard.writeText(text),writeLog:m=>Log.error(m,'app')};
document.querySelectorAll('[data-ic]').forEach(e=>e.replaceWith(icon(e.dataset.ic,Number(e.dataset.size)||16)));
if(window.logFiles)$('#logs-folder').hidden=false;
/* logs.js: Activity log page. */
/* ---------- Activity log (page view) ---------- */
const LOGS={entries:[],mode:'all',level:'all',hideCat:new Set(),hideSrc:new Set(),sources:[],sel:new Set(),anchor:null,range:'all',limit:1000,search:'',expanded:new Set(),truncated:false,loading:false,follow:true};
const logTime=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3,hour12:true});
function visibleLogs(){
  const now=Date.now(),ranges={all:0,'15m':15*60e3,'1h':60*60e3,'24h':24*60*60e3,'7d':7*864e5,'30d':30*864e5},cutoff=ranges[LOGS.range]?now-ranges[LOGS.range]:0;
  let match;
  if(LOGS.search){
    try{
      const regex=/^\/([\s\S]*)\/([i]*)$/.exec(LOGS.search);
      if(regex)match=new RegExp(regex[1],regex[2]||'');
      else{const query=LOGS.search.toLowerCase();match=value=>value.toLowerCase().includes(query)}
    }catch(e){return[]}
  }
  return LOGS.entries.filter(entry=>{
    const level=entry.level==='WARNING'?'WARN':entry.level;
    if(LOGS.level!=='all'&&level!==LOGS.level)return false;
    if(LOGS.hideSrc.has(entry.source||'app')||LOGS.hideCat.has(logCat(entry)))return false;
    const cat=logCat(entry);
    if(LOGS.mode==='all'&&cat==='ping'&&(level==='INFO'||level==='DEBUG'))return false;
    if(LOGS.mode==='problem'&&level!=='WARN'&&level!=='ERROR')return false;
    if(!['all','problem'].includes(LOGS.mode)&&cat!==LOGS.mode)return false;
    if(cutoff&&Date.parse(entry.time)<cutoff)return false;
    if(match){const value=`${entry.time} ${level} ${entry.source} ${entry.message}`;if(match instanceof RegExp?!match.test(value):!match(value))return false}
    return true
  }).slice(-LOGS.limit)}
/* Category of an entry. Older log files used kind run/request/log; map them onto the new categories. */
const LOG_BG=/^POST (ping|list|dlist|trashlist|synclist|upstatus|thumb|filerange|dpaths|file|upchunk|syncput|syncdel|logs)\b/;
const LOG_CAT_LABEL={audit:'Audit',sync:'Sync',ping:'Ping',system:'System'};
function logCat(entry){
  const k=entry.kind;
  if(k==='audit'||k==='sync'||k==='ping'||k==='system')return k;
  if(k==='run')return /sync/i.test(entry.message)?(/sync started|0 operation\(s\) · 0 error/i.test(entry.message)?'ping':'sync'):'system';
  if(k==='request')return LOG_BG.test(entry.message)?'ping':'audit';
  return 'system'}
/* "POST /sync/plan 200 · 99 ms" -> method badge, path, coloured status, duration */
/* ---------- Log rendering: scale, ids, highlighting, windowed list ---------- */
const LOG_ROW=29;                                        // height of a collapsed row (px); keeps the window maths exact
const LOG_SCALES=[1000,10000,100000,1000000];
const logIdWidth=()=>Math.max(String(LOGS.limit).length,String(LOGS.entries.length).length);          // 1k -> 4 digits, 10k -> 5, 100k -> 6, 1M -> 7
const logId=n=>String(n).padStart(logIdWidth(),'0');     // every row (old and new) is padded to the current scale
const numberLogs=list=>{list.forEach((x,i)=>{x.seq=i+1});return list};   // seq is unique per scale (1..limit) and ignores filters
LOGS.heights=new Map();LOGS.view=null;LOGS.win=null;LOGS.lastLoad=0;
/* Message highlighting: one pass, soft colours, regular weight. */
const LOG_TOKEN=new RegExp([
  '(?<str>"[^"\\n]*")',
  '(?<url>https?://[^\\s"<>]+)',
  '(?<path>[A-Za-z]:\\\\.*?(?=\\s+(?:→|->)\\s|\\s·\\s|$))',
  '(?<arrow>→|->)',
  '(?<dot>\\s·\\s)',
  '(?<bad>\\b(?:errors?|failed|failure|exception|uncaught|denied|refused|timed out|could not)\\b)',
  '(?<warn>\\b(?:warning|skipped|retry|retrying|offline|paused)\\b)',
  '(?<good>\\b(?:saved|started|synced|restored|connected|completed|created|uploaded)\\b)',
  '(?<num>(?<![\\w.])\\d+(?:[.,]\\d+)?(?:\\s?(?:ms|kb|mb|gb|s|%))?(?![\\w]))'
].join('|'),'gi');
function logRich(text){
  const out=[];let last=0;
  for(const m of text.matchAll(LOG_TOKEN)){
    if(m.index>last)out.push(text.slice(last,m.index));
    const key=Object.keys(m.groups).find(k=>m.groups[k]!==undefined);
    out.push(el('span',{class:'lt-'+key},m[0]));last=m.index+m[0].length}
  if(last<text.length)out.push(text.slice(last));
  return out}
function logMessage(text){
  const tag=/^\[(Run|Queue|Drive|API|Scan)\]\s*/.exec(text);
  if(tag)return[el('span',{class:'logs-text'},el('span',{class:'lt-tag tag-'+tag[1].toLowerCase()},tag[1]),...logRich(text.slice(tag[0].length)))];
  const m=/^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)\s+(\d{3})(?:\s*·\s*(\d+)\s*ms)?(.*)$/.exec(text);
  if(m){
    const code=Number(m[3]);
    return[el('span',{class:'logs-method '+m[1].toLowerCase()},m[1]),el('span',{class:'logs-path'},m[2]),el('span',{class:'logs-code '+(code>=400?'bad':'ok')},m[3]),
      m[4]?el('span',{class:'logs-ms'},m[4]+' ms'):'',m[5]&&m[5].trim()?el('span',{class:'logs-rest'},...logRich(m[5].replace(/^\s*·\s*/,''))):'']}
  const label=/^([A-Z][A-Za-z ]{2,28}):\s+(.+)$/.exec(text);
  if(label){
    const items=label[1]==='Changed settings'
      ?label[2].split(/,\s*/).flatMap((x,i)=>[...(i?[el('span',{class:'lt-sep'},', ')]:[]),el('span',{class:'lt-item'},x)])
      :logRich(label[2]);
    return[el('span',{class:'logs-text'},el('span',{class:'lt-label'},...logRich(label[1]),':'),' ',...items)]}
  return[el('span',{class:'logs-text'},...logRich(text))]}
function logTimeNode(date){                              // hh:mm:ss stays bright, .milliseconds and AM/PM fade back
  const parts=logTime.formatToParts(date),nodes=[];
  parts.forEach((p,i)=>{
    if(p.type==='literal'&&parts[i+1]&&parts[i+1].type==='fractionalSecond')return;
    if(p.type==='fractionalSecond')nodes.push(el('span',{class:'lt-dim'},'.'+p.value));
    else if(p.type==='dayPeriod')nodes.push(el('span',{class:'lt-dim'},p.value));
    else nodes.push(p.value)});
  return el('time',{title:date.toLocaleString()},...nodes)}
async function copyLogEntry(entry){
  try{await desk.clipWrite({text:formatLogs([entry],'log')});toast('Log entry copied',true)}
  catch(e){toast('Could not copy log entry: '+e.message)}}
function logRows(entry,index,visible){
  const date=new Date(entry.time),expanded=LOGS.expanded.has(entry.id),flat=entry.message.split('\n')[0].replace(/\s+/g,' ');
  const preview=flat.length>400?flat.slice(0,400)+'…':flat;
  const toggle=()=>{expanded?LOGS.expanded.delete(entry.id):LOGS.expanded.add(entry.id);LOGS.follow=false;syncFollow();renderLogs()};
  const cat=logCat(entry),picked=LOGS.sel.has(entry.id);
  const pick=e=>{
    if(e.shiftKey&&LOGS.anchor){const ids=visible.map(x=>x.id),a=ids.indexOf(LOGS.anchor),b=ids.indexOf(entry.id);
      if(a>-1&&b>-1){const[lo,hi]=a<b?[a,b]:[b,a];if(!(e.ctrlKey||e.metaKey))LOGS.sel.clear();ids.slice(lo,hi+1).forEach(id=>LOGS.sel.add(id));getSelection().removeAllRanges();LOGS.follow=false;syncFollow();renderLogs();return}}
    picked?LOGS.sel.delete(entry.id):LOGS.sel.add(entry.id);LOGS.anchor=entry.id;LOGS.follow=false;syncFollow();renderLogs()};
  const row=el('article',{class:'logs-row cat-'+cat+(expanded?' expanded':'')+(picked?' selected':''),'data-id':entry.id,'aria-selected':String(picked),onclick:e=>{
    if(e.target.closest('button'))return;
    if(e.ctrlKey||e.metaKey||e.shiftKey){e.preventDefault();pick(e);return}
    if(getSelection().toString())return;
    if(LOGS.sel.size){LOGS.sel.clear();LOGS.anchor=entry.id}
    toggle()}},
    el('label',{class:'logs-check',title:picked?'Deselect line (Shift+click for a range)':'Select line (Shift+click for a range)',onclick:e=>e.stopPropagation()},el('input',{type:'checkbox',checked:picked,'aria-label':'Select log line '+logId(entry.seq||index+1),onclick:e=>{e.stopPropagation();e.preventDefault();pick(e)}})),
    el('span',{class:'logs-number'},el('button',{class:'logs-expand',type:'button',title:expanded?'Fold entry':'Expand entry','aria-expanded':String(expanded),onclick:toggle},icon('chev',12)),el('span',{class:'logs-id'},logId(entry.seq||index+1))),
    logTimeNode(date),
    el('span',{class:'logs-level '+entry.level.toLowerCase()},entry.level),
    el('span',{class:'logs-cat '+cat,title:'Source: '+entry.source},LOG_CAT_LABEL[cat]),
    el('span',{class:'logs-message',title:entry.message},logMessage(preview)),
    el('button',{class:'logs-row-copy',type:'button',title:picked&&LOGS.sel.size>1?`Copy ${LOGS.sel.size} selected lines`:'Copy line','aria-label':'Copy log line',onclick:e=>{e.stopPropagation();
      picked&&LOGS.sel.size>1?copySelectedLogs():copyLogEntry(entry).then(()=>{const b=e.currentTarget||e.target.closest('button');if(b){b.classList.add('done');setTimeout(()=>b.classList.remove('done'),1100)}})}},icon('copy',13)));
  return expanded?[row,el('div',{class:'logs-detail'},el('button',{class:'logs-copy-entry',type:'button',onclick:()=>copyLogEntry(entry)},'Copy entry'),el('pre',{},entry.message))]:[row]}
/* Only the rows near the viewport exist in the DOM, so 100k or 1M lines scroll as smoothly as 1k. */
function logTops(visible){
  if(!LOGS.expanded.size)return null;
  const n=visible.length,tops=new Float64Array(n+1);
  for(let i=0;i<n;i++){const id=visible[i].id;tops[i+1]=tops[i]+(LOGS.expanded.has(id)?(LOGS.heights.get(id)||LOG_ROW+130):LOG_ROW)}
  return tops}
const logTopOf=(v,i)=>v.tops?v.tops[i]:i*LOG_ROW;
const logTotal=v=>logTopOf(v,v.visible.length);
function logIndexAt(v,y){
  const n=v.visible.length;
  if(!v.tops)return Math.min(n,Math.max(0,Math.floor(y/LOG_ROW)));
  let lo=0,hi=n;while(lo<hi){const mid=(lo+hi)>>1;if(v.tops[mid+1]<=y)lo=mid+1;else hi=mid}
  return lo}
function paintLogWindow(force){
  const list=$('#logs-entries'),v=LOGS.view;if(!v)return;
  const n=v.visible.length;
  if(!n){list.replaceChildren(el('div',{class:'logs-empty'},'No log entries match these filters.'));LOGS.win=null;return}
  const OVER=14,top=list.scrollTop,h=list.clientHeight||700;
  const start=Math.max(0,logIndexAt(v,top)-OVER),end=Math.min(n,logIndexAt(v,top+h)+1+OVER);
  if(!force&&LOGS.win&&LOGS.win.v===v&&LOGS.win.start===start&&LOGS.win.end===end)return;
  LOGS.win={v,start,end};
  const nodes=[el('div',{class:'logs-pad',style:`height:${logTopOf(v,start)}px`})];
  for(let i=start;i<end;i++)nodes.push(...logRows(v.visible[i],i,v.visible));
  nodes.push(el('div',{class:'logs-pad',style:`height:${Math.max(0,logTotal(v)-logTopOf(v,end))}px`}));
  const keep=list.scrollTop;list.replaceChildren(...nodes);if(list.scrollTop!==keep)list.scrollTop=keep;
  measureExpandedLogs(list,v)}
function measureExpandedLogs(list,v){                    // expanded rows have free height: measure them once so the spacers stay honest
  if(!LOGS.expanded.size)return;
  let changed=false;
  list.querySelectorAll('.logs-row.expanded').forEach(row=>{
    const next=row.nextElementSibling,detail=next&&next.classList.contains('logs-detail')?next:null;
    let hgt=row.offsetHeight;
    if(detail){const cs=getComputedStyle(detail);hgt+=detail.offsetHeight+parseFloat(cs.marginTop)+parseFloat(cs.marginBottom)}
    if(Math.abs((LOGS.heights.get(row.dataset.id)||0)-hgt)>1){LOGS.heights.set(row.dataset.id,hgt);changed=true}});
  if(changed&&!LOGS.remeasuring){LOGS.remeasuring=true;v.tops=logTops(v.visible);paintLogWindow(true);LOGS.remeasuring=false}}
(()=>{let queued=false;
  $('#logs-entries').addEventListener('scroll',()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;paintLogWindow()})},{passive:true});
  addEventListener('resize',()=>{if($('#logs').hidden)return;LOGS.heights.clear();if(LOGS.view)LOGS.view.tops=logTops(LOGS.view.visible);paintLogWindow(true)})})();
function renderLogs(){
  const list=$('#logs-entries'),visible=visibleLogs(),search=$('#logs-search').value.trim();
  let regexError='';
  if(search.startsWith('/'))try{new RegExp(search.slice(1,search.lastIndexOf('/')<1?search.length:search.lastIndexOf('/')))}catch(e){regexError=e.message}
  const errors=LOGS.entries.filter(entry=>entry.level==='ERROR').length;
  $('#logs-status').textContent=regexError?`Invalid regex: ${regexError}`:`${errors} error${errors===1?'':'s'} · ${Health.list().length} active warning${Health.list().length===1?'':'s'}`;
  $('#logs-status').classList.toggle('has-errors',!!errors||!!regexError);
  $('#logs-dot').classList.toggle('bad',!!errors||!!regexError);
  const days=Log.retention;
  $('#logs-count').textContent=`${visible.length} shown of ${LOGS.entries.length} loaded${LOGS.truncated?' (older entries omitted)':''} · ${days?`Kept ${days} days`:'Kept indefinitely'}`;
  const sources=[...new Set(LOGS.entries.map(entry=>entry.source).filter(Boolean))].sort();
  LOGS.sources=sources;paintLogPick();
  if(regexError){list.replaceChildren(el('div',{class:'logs-empty'},`Invalid regular expression: ${regexError}`));LOGS.view=null;return}
  list.closest('.logs-table').style.setProperty('--idw',(logIdWidth()*8+26)+'px');   // # column grows with the scale
  const wasTop=list.scrollTop,view={visible,tops:null};view.tops=logTops(visible);LOGS.view=view;
  const visIds=new Set(visible.map(x=>x.id));[...LOGS.sel].forEach(id=>{if(!visIds.has(id))LOGS.sel.delete(id)});paintLogSel();
  const total=logTotal(view);
  list.replaceChildren(el('div',{class:'logs-pad',style:`height:${total}px`}));       // gives the scroller its full height before the window is painted
  list.scrollTop=LOGS.follow?total:wasTop;
  paintLogWindow(true);
  if(LOGS.follow)list.scrollTop=list.scrollHeight}
function syncFollow(){const b=$('#logs-follow');b.classList.toggle('on',LOGS.follow);b.setAttribute('aria-pressed',String(LOGS.follow))}
async function loadLogs(){
  if(LOGS.loading){LOGS.again=true;return}
  LOGS.loading=true;
  try{const want=LOGS.range!=='all'?Math.max(LOGS.limit,100000):LOGS.limit;const result=await desk.readLogs(want);LOGS.entries=numberLogs(result.entries.map(e=>({...e,message:redact(e.message)})).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)).slice(-want));LOGS.truncated=!!result.truncated;LOGS.lastLoad=Date.now();renderLogs()}
  catch(e){$('#logs-status').textContent='Could not read logs';$('#logs-status').classList.add('has-errors');$('#logs-entries').replaceChildren(el('div',{class:'logs-empty'},e.message));toast('Could not read application logs: '+e.message)}
  finally{LOGS.loading=false;if(LOGS.again){LOGS.again=false;loadLogs()}}}
function openLogs(){
  $('#logs').hidden=false;LOGS.follow=true;syncFollow();loadLogs()}
function formatLogs(entries,format){
  return format==='jsonl'?entries.map(entry=>JSON.stringify(entry)).join('\n'):entries.map(entry=>`${entry.time} ${entry.level} [${entry.source}] ${entry.message}`).join('\n')}
function formatVisibleLogs(format){return formatLogs(visibleLogs(),format)}
function setLogsMenu(open){
  $('#logs-menu').hidden=!open;$('#logs-more').setAttribute('aria-expanded',String(open));$('#logs-more').classList.toggle('on',open)}
$('#open-logs').onclick=()=>{$('#cfgDlg').close();openLogs()};
$('#logs-close').onclick=()=>{setLogsMenu(false);setLogPick(false);$('#logs').hidden=true};
$('#logs-more').onclick=e=>{e.stopPropagation();setLogsMenu($('#logs-menu').hidden)};
document.addEventListener('mousedown',e=>{if(!$('#logs-menu').hidden&&!e.target.closest('#logs-menu,#logs-more'))setLogsMenu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#logs-menu').hidden)setLogsMenu(false)});
document.querySelectorAll('[data-log-level]').forEach(button=>button.onclick=()=>{
  LOGS.level=button.dataset.logLevel;document.querySelectorAll('[data-log-level]').forEach(item=>item.classList.toggle('on',item===button));renderLogs()});
document.querySelectorAll('[data-log-mode]').forEach(button=>button.onclick=()=>{
  LOGS.mode=button.dataset.logMode;document.querySelectorAll('[data-log-mode]').forEach(item=>item.classList.toggle('on',item===button));renderLogs()});
/* Checklist filter: tick the categories and sources to show. Hidden ones are remembered, so new sources show by default. */
const LOGPICK_KEY='inknotes_logs_pick';
(()=>{let v={};try{v=JSON.parse(localStorage.getItem(LOGPICK_KEY)||'{}')}catch(e){}
  LOGS.hideCat=new Set(Array.isArray(v.cat)?v.cat:[]);LOGS.hideSrc=new Set(Array.isArray(v.src)?v.src:[])})();
const saveLogPick=()=>{try{localStorage.setItem(LOGPICK_KEY,JSON.stringify({cat:[...LOGS.hideCat],src:[...LOGS.hideSrc]}))}catch(e){}};
function paintLogPick(){
  const cats=Object.keys(LOG_CAT_LABEL),srcs=LOGS.sources||[];
  const hc=cats.filter(c=>LOGS.hideCat.has(c)).length,hs=srcs.filter(x=>LOGS.hideSrc.has(x)).length;
  $('#logs-pick-label').textContent=!hc&&!hs?'Showing all':`${cats.length-hc}/${cats.length} categories · ${srcs.length-hs}/${srcs.length} sources`;
  $('#logs-pick').classList.toggle('on',!!(hc||hs));
  const pop=$('#logs-pick-pop');if(pop.hidden)return;
  const counts={cat:{},src:{}};for(const e of LOGS.entries){const c=logCat(e),x=e.source||'app';counts.cat[c]=(counts.cat[c]||0)+1;counts.src[x]=(counts.src[x]||0)+1}
  const change=()=>{saveLogPick();renderLogs()};
  const section=(title,items,hidden,label,cnt)=>el('section',{class:'logs-pick-sec'},
    el('div',{class:'logs-pick-head'},el('h4',{},title),el('span',{class:'sp'}),
      el('button',{type:'button',onclick:()=>{items.forEach(i=>hidden.delete(i));change()}},'All'),
      el('button',{type:'button',onclick:()=>{items.forEach(i=>hidden.add(i));change()}},'None')),
    ...(items.length?items.map(i=>el('div',{class:'logs-pick-row'},
      el('label',{},el('input',{type:'checkbox',checked:!hidden.has(i),onchange:e=>{e.target.checked?hidden.delete(i):hidden.add(i);change()}}),
        el('span',{class:'logs-pick-name'},label(i)),el('small',{},String(cnt[i]||0))),
      el('button',{type:'button',class:'logs-pick-only',title:'Show only this',onclick:()=>{items.forEach(x=>x===i?hidden.delete(x):hidden.add(x));change()}},'Only'))):[el('div',{class:'logs-pick-empty'},'Nothing logged yet')]));
  pop.replaceChildren(
    section('Categories',cats,LOGS.hideCat,c=>LOG_CAT_LABEL[c],counts.cat),
    section('Sources',srcs,LOGS.hideSrc,x=>x,counts.src),
    el('div',{class:'logs-pick-foot'},el('button',{type:'button',onclick:()=>{LOGS.hideCat.clear();LOGS.hideSrc.clear();change()}},'Reset to show everything')))}
function setLogPick(open){const pop=$('#logs-pick-pop');pop.hidden=!open;$('#logs-pick').setAttribute('aria-expanded',String(open));paintLogPick()}
$('#logs-pick').onclick=e=>{e.stopPropagation();setLogPick($('#logs-pick-pop').hidden)};
document.addEventListener('mousedown',e=>{if(!$('#logs-pick-pop').hidden&&!e.target.closest('.logs-pick-wrap'))setLogPick(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#logs-pick-pop').hidden)setLogPick(false)});
/* time range: chips, remembered; a range reaches back past the normal line limit (the filter only sees lines that were loaded) */
const paintRange=()=>document.querySelectorAll('#logs-range [data-log-range]').forEach(b=>{const on=b.dataset.logRange===LOGS.range;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on))});
(()=>{try{const r=localStorage.getItem('inknotes_logs_range');if(['all','15m','1h','24h','7d','30d'].includes(r))LOGS.range=r}catch(x){}paintRange()})();
$('#logs-range').addEventListener('click',e=>{const b=e.target.closest('[data-log-range]');if(!b)return;LOGS.range=b.dataset.logRange;try{localStorage.setItem('inknotes_logs_range',LOGS.range)}catch(x){}paintRange();renderLogs();loadLogs()});
(()=>{const saved=Number(localStorage.getItem('inknotes_logs_limit'));if(LOG_SCALES.includes(saved)){LOGS.limit=saved;$('#logs-limit').value=String(saved)}})();
$('#logs-limit').onchange=e=>{LOGS.limit=Number(e.target.value);try{localStorage.setItem('inknotes_logs_limit',String(LOGS.limit))}catch(x){}
  LOGS.heights.clear();renderLogs();loadLogs()};   // ids re-pad to the new scale at once, then more history loads in
$('#logs-search').oninput=e=>{LOGS.search=e.target.value;renderLogs()};
$('#logs-follow').onclick=()=>{LOGS.follow=!LOGS.follow;syncFollow();if(LOGS.follow)loadLogs()};
$('#logs-fold').onclick=()=>{LOGS.expanded.clear();renderLogs()};
$('#logs-unfold').onclick=()=>{LOGS.expanded=new Set(visibleLogs().map(entry=>entry.id));LOGS.follow=false;syncFollow();renderLogs()};
/* Multi-line selection: Ctrl/Cmd+click toggles a line, Shift+click selects a range, Ctrl+C copies, Esc clears. */
const selectedLogs=()=>LOGS.entries.filter(x=>LOGS.sel.has(x.id));
async function copySelectedLogs(){const list=selectedLogs();if(!list.length)return;
  try{await desk.clipWrite({text:formatLogs(list,'log')});toast(`${list.length} log line${list.length===1?'':'s'} copied`,true)}catch(e){toast('Could not copy logs: '+e.message)}}
function paintLogSel(){const bar=$('#logs-selbar');if(!bar)return;const n=LOGS.sel.size;bar.hidden=!n;
  const hc=$('#logs-checkall');if(hc){const tot=LOGS.view?LOGS.view.visible.length:0;hc.checked=!!n&&n>=tot&&tot>0;hc.indeterminate=!!n&&n<tot;document.querySelector('.logs-table').classList.toggle('has-sel',!!n)}
  if(n)bar.replaceChildren(el('b',{},`${n} line${n===1?'':'s'} selected`),
    el('button',{type:'button',class:'pri',onclick:copySelectedLogs},icon('copy',13),'Copy'),
    el('button',{type:'button',onclick:()=>{LOGS.sel=new Set(visibleLogs().map(x=>x.id));renderLogs()}},'Select all'),
    el('button',{type:'button',onclick:()=>{LOGS.sel.clear();renderLogs()}},'Clear'))}
document.addEventListener('keydown',e=>{
  if($('#logs').hidden||e.target.closest&&e.target.closest('input,textarea,select,dialog'))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&LOGS.sel.size&&!getSelection().toString()){e.preventDefault();copySelectedLogs()}
  else if(e.key==='Escape'&&LOGS.sel.size&&$('#logs-menu').hidden&&$('#logs-pick-pop').hidden){LOGS.sel.clear();renderLogs()}});
$('#logs-checkall').onclick=e=>{e.preventDefault();const v=visibleLogs();LOGS.follow=false;syncFollow();LOGS.sel=(LOGS.sel.size&&LOGS.sel.size>=v.length)?new Set():new Set(v.map(x=>x.id));renderLogs()};
const copyVisibleLogs=async()=>{setLogsMenu(false);try{await desk.clipWrite({text:formatVisibleLogs('log')});toast('Visible logs copied',true)}catch(e){toast('Could not copy logs: '+e.message)}};
$('#logs-copy').onclick=copyVisibleLogs;$('#logs-copy2').onclick=copyVisibleLogs;
document.querySelectorAll('[data-log-export]').forEach(button=>button.onclick=()=>{
  const format=button.dataset.logExport,content=formatVisibleLogs(format),mime=format==='jsonl'?'application/x-ndjson':'text/plain';
  triggerDownload(new Blob([content],{type:mime}),`inknotes-log-${stamp()}.${format}`);setLogsMenu(false)});
$('#logs-fullscreen').onclick=async()=>{
  setLogsMenu(false);const shell=$('#logs-shell');
  try{if(document.fullscreenElement===shell)await document.exitFullscreen();else await shell.requestFullscreen()}
  catch(e){toast('Could not toggle full screen: '+e.message)}};
document.addEventListener('fullscreenchange',()=>{$('#logs-fs-label').textContent=document.fullscreenElement===$('#logs-shell')?'Exit full screen':'Full screen'});
const logSettings=()=>{setLogsMenu(false);Settings.open('storage')};
$('#logs-wizard').onclick=logSettings;$('#logs-wizard2').onclick=logSettings;
$('#logs-folder').onclick=async()=>{setLogsMenu(false);try{await desk.openLogFolder()}catch(e){toast('Could not open log folder: '+e.message)}};
const clearLogs=async()=>{
  setLogsMenu(false);
  if(!await ask({title:'Clear application logs?',msg:'This permanently deletes the local diagnostic log files.',ok:'Clear logs',input:false,danger:true}))return;
  try{const result=await desk.clearLogs();LOGS.entries=[];LOGS.truncated=false;renderLogs();toast(`Cleared ${result.removed} log file${result.removed===1?'':'s'}`,true)}
  catch(e){toast('Could not clear logs: '+e.message)}};
$('#logs-clear').onclick=clearLogs;$('#logs-trash').onclick=clearLogs;
Bus.on('health',()=>{if(!$('#logs').hidden)renderLogs()});
let logDue=0;Bus.on('log',()=>{if(logDue||$('#logs').hidden||!LOGS.follow)return;logDue=setTimeout(()=>{logDue=0;loadLogs()},LOGS.limit>10000?15000:500)});   // one reload for a burst of lines

/* ---------- Settings dialog ---------- */
const sdTab=t=>{document.querySelectorAll('#sdnav button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));document.querySelectorAll('.sd-pane').forEach(p=>p.classList.toggle('on',p.dataset.pane===t))};
const paintHistory=async()=>{
  const cat=$('#h_cat').value,info=await Sync.activity();
  const rows=info.rows.filter(r=>!cat||(cat==='error'?r.error:r.cat===cat));
  $('#h_list').replaceChildren(...(rows.length?rows:[{text:'Nothing yet.'}]).map(r=>{
    const line=document.createElement('div'),text=document.createElement('b'),when=document.createElement('span');
    line.className='sd-row';text.textContent=(r.error?'Failed: ':'')+r.text;text.dir='auto';
    if(r.at)when.textContent=new Date(r.at).toLocaleString()+(r.count?` ×${r.count}`:r.error?'':` · ↑${Sync.size(r.sentUp||0)} ↓${Sync.size(r.got||0)}`);
    line.append(text,when);return line}))};
$('#h_cat').onchange=paintHistory;
$('#sdnav').addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b){sdTab(b.dataset.tab);if(b.dataset.tab==='history')paintHistory()}});
// Pen pressure: the sliders, and a pad that draws with the values shown, before they are saved.
const penValues=()=>({on:$('#o_pen').checked,strength:Number($('#o_strength').value),feel:Number($('#o_feel').value)});
function penLabels(){
  const v=penValues();
  $('#o_strength_v').textContent=`${v.strength}%`;
  $('#o_feel_v').textContent=v.feel?`${v.feel<0?'Softer':'Firmer'} ${Math.abs(v.feel)}`:'Normal';
  $('#o_strength').disabled=$('#o_feel').disabled=!v.on}
function penWipe(){const c=$('#penPad');c.getContext('2d').clearRect(0,0,c.width,c.height);$('#penRead').textContent=''}
let penLast=null;
function penDraw(e){
  const c=$('#penPad'),r=c.getBoundingClientRect(),k=devicePixelRatio||1;
  if(c.width!==Math.round(r.width*k)){c.width=Math.round(r.width*k);c.height=Math.round(r.height*k)}
  const g=c.getContext('2d'),at={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top},pen=e.pointerType==='pen';
  const p=pen?Ink.curve(e.pressure||0.5,penValues()):0.5;
  g.setTransform(k,0,0,k,0,0);g.lineCap='round';g.strokeStyle=getComputedStyle(c).color;g.lineWidth=5*(0.35+1.3*p);
  const from=penLast?.id===e.pointerId?penLast:at;
  g.beginPath();g.moveTo(from.x,from.y);g.lineTo(at.x+0.1,at.y);g.stroke();penLast=at;
  $('#penRead').textContent=pen?`Pen, ${Math.round((e.pressure||0)*100)}% pressure`:`${e.pointerType==='touch'?'Finger':'Mouse'}, no pen pressure`}
$('#o_pen').onchange=$('#o_strength').oninput=$('#o_feel').oninput=penLabels;
$('#penClear').onclick=penWipe;
$('#penPad').onpointerdown=(e)=>{e.preventDefault();$('#penPad').setPointerCapture(e.pointerId);penLast=null;penDraw(e)};
$('#penPad').onpointermove=(e)=>{if(e.buttons&&penLast)penDraw(e)};
$('#penPad').onpointerup=$('#penPad').onpointercancel=()=>{penLast=null};
$('#penPad').oncontextmenu=(e)=>e.preventDefault();
// Press the new keys while the box is focused. Editing shortcuts are left alone.
$('#o_key').onkeydown=(e)=>{if(e.key==='Tab'||e.key==='Escape')return;e.preventDefault();const k=Inbox.shortcut.of(e);if(k&&!/^Ctrl\+(Shift\+)?[ACVXYZ]$/.test(k))e.target.value=k};
const paintShortcut=b=>{$('#o_bg_s').textContent=b.shortcut?'In your Windows Startup folder':'Turn on “Start with Windows” and Save to create it';$('#o_bg_show').disabled=!b.shortcut};
$('#o_bg_show').onclick=()=>window.desktop.showShortcut();
$('#o_taskbar').onclick=()=>window.desktop.taskbarSettings();
const BG=['startup','startMin','minTray','closeTray','trayQuick','globalKey'];
window.Settings={
  host:null,   // set by app.js: {get(), set(values), connect(), syncPanel(), status()}
  open(tab='conn'){
    const d=$('#cfgDlg'),v=this.host.get();
    $('#o_light').checked=v.light;$('#o_finger').checked=v.finger;$('#log_retention').value=String(Log.retention);
    $('#o_pen').checked=v.pen.on;$('#o_strength').value=v.pen.strength;$('#o_feel').value=v.pen.feel;penLabels();penWipe();
    $('#o_key').value=v.key;
    Account.paint();
    const boxes=BG.map(f=>$('#o_'+f));boxes.forEach(b=>{delete b.dataset.was;b.disabled=true});
    if(window.desktop?.background){$('#sdnav [data-tab=tray]').hidden=false;const kc=$('#o_key').closest('.sd-card');if(kc.parentElement.id!=='o_keyslot'){kc.previousElementSibling.remove();$('#o_keyslot').append(kc)};window.desktop.background().then(b=>{BG.forEach((f,i)=>{boxes[i].checked=b[f];boxes[i].dataset.was=b[f]?'1':'';boxes[i].disabled=false});paintShortcut(b)})}
    sdTab(tab);if(!d.open)d.showModal()}
};
$('#dx').onclick=()=>$('#cfgDlg').close();
$('#ds').onclick=async()=>{
  let conn;try{conn=await Account.save()}catch(e){sdTab('conn');return toast(e.message)}
  const v=Settings.host.get(),next={light:$('#o_light').checked,finger:$('#o_finger').checked,pen:penValues(),key:$('#o_key').value},days=Number($('#log_retention').value),changed=[];
  if(next.light!==v.light)changed.push('appearance');
  if(next.finger!==v.finger)changed.push('draw with a finger');
  if(next.key!==v.key)changed.push('quick capture shortcut');
  if(JSON.stringify(next.pen)!==JSON.stringify(v.pen))changed.push('pen pressure');
  if(days!==Log.retention){changed.push('log retention');Log.setRetention(days)}
  if($('#o_startup').dataset.was!==undefined){
    next.background=Object.fromEntries(BG.map(f=>[f,$('#o_'+f).checked]));
    if(BG.some(f=>$('#o_'+f).checked!==!!$('#o_'+f).dataset.was))changed.push('startup and tray');
  }
  Settings.host.set(next);
  if(conn.changed.length)changed.push(...conn.changed);
  Log.audit(`Changed settings: ${changed.join(', ')||'none'}`,'settings');
  $('#cfgDlg').close();toast('Settings saved',true);conn.after()};
})();
