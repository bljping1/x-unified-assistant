import {relationshipStatistics} from '../core/statistics.js';
export {chinaDayStart} from '../core/statistics.js';
import { DomainError } from '../core/relations.js';
const fail=c=>{throw new DomainError(c)};
const TYPES=['daily','gem','rank'];
const count=v=>v===null||(Number.isSafeInteger(v)&&v>=0);
export function validateCard(input) {
 if(!input||!TYPES.includes(input.type))fail('INVALID_CARD_TYPE');
 for(const field of ['headline1','headline2','signature'])if(input[field]!==undefined&&(typeof input[field]!=='string'||input[field].length>18||/[\r\n]/.test(input[field])))fail('INVALID_CARD_TEXT');
 if(typeof input.name!=='string'||!input.name.trim()||input.name.length>200)fail('INVALID_CARD_NAME');
 if(typeof input.handle!=='string'||!/^[a-zA-Z0-9_]{1,15}$/.test(input.handle))fail('INVALID_CARD_HANDLE');
 if(!['fixture','local','server'].includes(input.source))fail('INVALID_CARD_SOURCE');
 for(const key of ['generatedAt','observedAt','periodStart','periodEnd'])if(!Number.isSafeInteger(input[key])||input[key]<0)fail('INVALID_CARD_TIME');
 if(input.periodStart>input.periodEnd||input.periodEnd>input.generatedAt||input.observedAt>input.generatedAt)fail('INVALID_CARD_TIME');
 if(input.dailyScope!==undefined&&!['complete','partial','unknown'].includes(input.dailyScope))fail('INVALID_CARD_SCOPE');
 if(!count(input.value)||!count(input.returned)||!count(input.gems))fail('INVALID_CARD_COUNT');
 if(input.type==='rank'&&!['all','small','large'].includes(input.size))fail('INVALID_RANK_SIZE');
 if(input.type==='rank'&&!['today','week'].includes(input.period))fail('INVALID_RANK_PERIOD');
 if(input.type==='rank'&&!['ranked','unranked','unknown'].includes(input.rankStatus))fail('INVALID_RANK_STATUS');
 if(input.type==='rank'&&(input.rankStatus==='ranked'?(input.value===null||input.value<1):input.value!==null))fail('INVALID_RANK_VALUE');
 // Local observations cannot attest community reputation or ranking.
 if(input.source==='local'&&(input.type!=='daily'||input.gems!==null))fail('UNVERIFIED_COMMUNITY_DATA');
 return structuredClone(input);
}
export function displayCount(value){
 if(!count(value))fail('INVALID_CARD_COUNT');
 if(value===null)return '待核实';
 if(value<10000)return String(value).padStart(2,'0');
 if(value<100000000)return `${Math.floor(value/1000)/10}万`;
 return `${Math.floor(value/10000000)/10}亿`;
}
export function chinaTime(ms,full=false){
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',...(full?{hour:'2-digit',minute:'2-digit',hour12:false}:{})}).format(ms);
 return date.replaceAll('-','.');
}
export function dailyCardFromAccount(account,{name,handle,headline1,headline2,signature},now=Date.now()){
 if(account.lastObservationAt===null)fail('NO_OBSERVATIONS');
 const stats=relationshipStatistics(account,now);
 return validateCard({type:'daily',name,handle,...Object.fromEntries(Object.entries({headline1,headline2,signature}).filter(([,v])=>v!==undefined)),source:stats.source,
 generatedAt:now,observedAt:account.lastObservationAt,periodStart:stats.from,periodEnd:stats.to,
 dailyScope:stats.dailyScope,value:stats.newMutual,returned:stats.returned,gems:stats.gems});
}
const themes={daily:{bg:'#245de3',fg:'#ffffff',accent:'#dbfba6',lines:['今天的真诚，','有人接住了。'],eyebrow:'TODAY’S BLUE'},gem:{bg:'#143e36',fg:'#ffffff',accent:'#ccedcf',lines:['我的蓝朋友，','给我撑场。'],eyebrow:'GOOD COMPANY'},rank:{bg:'#f7e9cc',fg:'#433827',accent:'#805020',lines:['账号还小，','朋友刚刚好。'],eyebrow:'SMALL ACCOUNT'}};
/** Presentation never turns missing observations into a numeric achievement. */
export function cardPresentation(input,{preview=false}={}){
 const m=validateCard(input),unknown=m.value===null;
 let title=unknown?['今天，也想认识','认真交流的你。']:m.value===0?['故事刚刚开始，','来交个蓝朋友。']:themes[m.type].lines;
 if(m.type==='rank'){
  if(m.rankStatus==='unranked')title=['还没上榜，','先交个朋友。'];
  else if(m.size!=='small'&&!unknown)title=['今天的认可，','值得被看见。'];
 }
 const stats=[];
 if(m.type==='daily'){
  if(m.gems!==null)stats.push(`新宝石 ${m.gems}`);
  if(m.returned!==null)stats.push(`浪子回蓝 ${m.returned}`);
 }
 return {
  title:[m.headline1?.trim()||title[0],m.headline2?.trim()||title[1]],
  invitation:unknown,
  numeral:unknown?(m.type==='rank'&&m.rankStatus==='unranked'?'先交朋友':'一起聊聊'):displayCount(m.value),
  unit:unknown?'从一次真诚互动开始':m.type==='daily'?'位 · 今日检测到新互关':m.type==='gem'?'位 · 当前有效蓝宝石评分者':`${{all:'全部账号',small:'千粉以内',large:'千粉以上'}[m.size]} · ${m.period==='today'?'今日榜':'近 7 天榜'} · 第 ${m.value} 名`,
  detail:preview?'版式预览 · 完成检测后可制作':unknown?'今日暂无完整统计':stats.length?stats.join('    '):'每一份真诚，都值得被看见。',
  observed:preview?'完成首次检测后显示':chinaTime(m.observedAt,true),
  generated:preview?'保存或分享时制作':chinaTime(m.generatedAt,true)
 };
}
const font='"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
function graphemes(text){return [...new Intl.Segmenter('zh-CN',{granularity:'grapheme'}).segment(text)].map(v=>v.segment)}
/** Measures CJK/emoji before drawing; no remote font, image, DOM screenshot or upload. */
export async function renderCard(input,{canvas=document.createElement('canvas'),encode=true,preview=false}={}) {
 const m=validateCard(input);if(document.fonts)await document.fonts.ready;
 canvas.width=1080;canvas.height=1350;
 const ctx=canvas.getContext('2d');if(!ctx)fail('CANVAS_UNAVAILABLE');
 const theme=themes[m.type], boxes=[];
 ctx.fillStyle=theme.bg;ctx.fillRect(0,0,1080,1350);
 function text(value,x,y,size=48,color=theme.fg,weight=400,max=920){
  ctx.font=`${weight} ${size}px ${font}`;ctx.fillStyle=color;ctx.textBaseline='alphabetic';
  const chars=graphemes(String(value));let line=chars.join('');
  if(ctx.measureText(line).width>max){while(chars.length&&ctx.measureText(chars.join('')+'…').width>max)chars.pop();line=chars.join('')+'…'}
  ctx.fillText(line,x,y);boxes.push({text:line,x,y,size,width:ctx.measureText(line).width});return line;
 }
 text('蓝朋友 /',76,108,46,theme.fg,650);
 text(theme.eyebrow,650,104,30,theme.fg,450,354);
 const presentation=cardPresentation(m,{preview}),title=presentation.title;
 const titleSize=value=>{let size=90;ctx.font=`600 ${size}px ${font}`;while(size>48&&ctx.measureText(value).width>920){size--;ctx.font=`600 ${size}px ${font}`}return size};
 text(title[0],76,300,titleSize(title[0]),theme.fg,550);text(title[1],76,420,titleSize(title[1]),theme.accent,600);
 let numeral=presentation.numeral,size=presentation.invitation?116:250;
 ctx.font=`700 ${size}px ${font}`;while(size>90&&ctx.measureText(numeral).width>920){size-=4;ctx.font=`700 ${size}px ${font}`}
 text(numeral,76,715,size,theme.fg,700);
 text(presentation.unit,76,792,40,theme.fg,500);
 text(presentation.detail,76,871,36);
 ctx.strokeStyle=m.type==='rank'?'#ad916d':'#ffffff66';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(76,1010);ctx.lineTo(1004,1010);ctx.stroke();
 let handleSize=34;ctx.font=`400 ${handleSize}px ${font}`;
 while(handleSize>26&&ctx.measureText('@'+m.handle).width>420){handleSize--;ctx.font=`400 ${handleSize}px ${font}`}
 const handleWidth=ctx.measureText('@'+m.handle).width;
 text(m.name,76,1072,42,theme.fg,600,928-handleWidth-28);
 const nameWidth=boxes.at(-1).width;
 text('@'+m.handle,76+nameWidth+28,1072,handleSize,theme.fg,400,420);
 if(m.signature?.trim())text(m.signature,76,1134,40,theme.accent,400);
 const muted=m.type==='rank'?'#746448':'#c4d5fa';
 text('最近检测',76,1190,30,muted,400,175);text(presentation.observed,280,1190,34,theme.fg,500,724);
 text('图片生成',76,1240,30,muted,400,175);text(presentation.generated,280,1240,34,theme.fg,500,724);
 const footer=preview?'完成检测后，用你的真实记录制作':m.source==='fixture'?'设计样例 · 账号和数字均为虚构':m.source==='local'?(m.dailyScope==='partial'?'仅已检测范围 · 不代表官方认证':'本机观察记录 · 不代表官方认证'):'蓝朋友 · 社区统计';
 text((preview?'':'北京时间 · ')+footer,76,1296,28);
 return {blob:encode?await encodeCard(canvas):null,canvas,model:m,width:1080,height:1350,textBoxes:boxes};
}
/** Encode only on explicit save/share; the preview canvas is the export source. */
export async function encodeCard(canvas){
 const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new DomainError('PNG_ENCODE_FAILED')),'image/png'));
 return blob;
}
