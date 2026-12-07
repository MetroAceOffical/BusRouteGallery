import {layoutLabels} from './reference/label-layout.mjs';
import {esc,stationNameParts} from './reference/model.mjs';
import {sampleOverlayScale} from './reference/map-scale.mjs';

// 示意坐标和站序用于评审交互。正式展项将读取已核实的线网。
export const P={
 n:[355,53,'常州北站','mn'],x:[392,101,'通江路黄河路'],a:[392,155,'通江路太湖路'],
 s:[394,241,'怀德桥','mh','南行站台'],o:[414,234,'怀德桥','mh','北行站台'],
 p:[413,313,'兰陵路劳动路'],j:[432,377,'兰陵路人民路'],h:[433,440,'武进公交中心站'],
 w:[70,264,'钟楼公交中心站'],t:[160,257,'怀德路龙江路'],m:[265,250,'怀德路白云路'],
 y:[474,244,'南大街'],l:[558,250,'文化宫','mc'],b:[655,256,'红梅公园'],e:[765,269,'戚墅堰公交中心站'],
 q:[650,76,'常州客运中心'],r:[590,143,'常州火车站'],u:[516,194,'小东门商城'],
 v:[134,398,'荆川公园'],f:[224,373,'清潭新村'],k:[293,336,'劳动路长江路'],z:[480,397,'人民商场'],
 mn:[323,80,'常州北站','mn'],mh:[368,277,'怀德站','mh'],mc:[575,286,'文化宫站','mc'],
};
export const R={
 B1:{num:'B1',st:['n','x','a','s','p','j','h']},
 B1r:{num:'B1',st:['h','j','p','o','a','x','n']},
 B2:{num:'B2',st:['w','t','m','s','y','l','b','e']},
 B2r:{num:'B2',st:['e','b','l','y','o','m','t','w']},
 B11:{num:'B11',st:['q','r','u','y','p','h']},
 B11r:{num:'B11',st:['h','p','y','u','r','q']},
 20:{num:'20',st:['v','f','k','p','j','z'],detour:true},
 '20r':{num:'20',st:['z','j','p','k','f','v'],detour:true},
};
export const metroStops={
 mn:{line:'1',color:'#c22947'}, mh:{line:'2',color:'#2175ad'}, mc:{line:'1',color:'#c22947'},
};
export const oneWayTo={s:'武进公交中心站',o:'常州北站'};
export const routeColor=r=>'var(--r'+r+')';
const col=routeColor;
const name=k=>P[k][2], xy=k=>P[k].slice(0,2), outline=r=>R[r].st.map(k=>xy(k).join(',')).join(' ');
const textWidth=(text,size)=>[...text].reduce((sum,c)=>sum+(c===' '||c==='·'?0.45:1)*size,0);

export function drawSampleRoads(){const $=q=>document.querySelector(q);
const routes=Object.values(R).map(r=>r.st.map(k=>xy(k).join(',')).join(' '));
const otherRoads=['-15,176 186,128 302,138 444,101 602,64 820,26','29,465 112,375 174,252 156,117 119,-12','221,495 278,330 280,229 261,163 210,-6','370,-20 401,77 477,174 519,242 548,305 715,329 875,405','-10,320 142,383 295,418 522,428 620,465 870,506','726,-20 759,114 794,184 875,206','-10,43 103,105 279,181 391,210 533,158','-10,385 97,334 226,300 409,235 509,221','320,501 365,428 456,311 533,290 611,286','645,490 671,393 716,329 769,263 850,229'];
$('#roads').innerHTML=[...otherRoads,...routes].map((p,i)=>{const w=i<otherRoads.length?8:14;return '<polyline points="'+p+'" fill="none" stroke="var(--roadedge)" stroke-width="'+(w+2)+'" stroke-linejoin="round"/><polyline points="'+p+'" fill="none" stroke="var(--road)" stroke-width="'+w+'" stroke-linejoin="round"/>'}).join('');
}
export const stopFor=k=>({id:k,name:P[k][2],one:oneWayTo[k],metro:P[k][3],side:P[k][4]});
export const sampleLines=Object.entries(R).map(([id,r])=>({
 id,name:r.num+'路',start_stop:name(r.st[0]),end_stop:name(r.st.at(-1)),via_stops:r.st.map(stopFor),ready:true,
}));
export function sampleStation(k){
 const serves=line=>line.via_stops.some(stop=>stop.id===k);
 const services=new Set(sampleLines.filter(serves).map(line=>line.name));
 return {station:stopFor(k),lines:sampleLines.filter(line=>services.has(line.name)).map(line=>({...line,boardable:serves(line)}))};
}

const platformRoute={s:R.B1,o:R.B1r};
function directionHint(k){
 const route=platformRoute[k];
 if(route)return route.num+'路往'+name(route.st.at(-1));
 return oneWayTo[k]?'单向 · 往'+oneWayTo[k]:'';
}
export function sampleViewBox(target,zoom=1){
 const [x,y]=P[target]||P.s,w=840/zoom,h=485/zoom;
 return [Math.max(0,Math.min(840-w,x-w/2)),Math.max(0,Math.min(485-h,y-h/2)),w,h];
}
export function sampleScene(station,lines,focus,locatedStop=null,sampleZoom=1){
 const detail=sampleZoom>=1.5;
 const rect=document.querySelector('#map')?.getBoundingClientRect?.();
 // In the street view use CSS pixels for text and hit targets, even on a phone.
 const fit=detail&&rect?.width&&rect.height?Math.min(rect.width/840,rect.height/485):1;
 const mapWidth=840*fit,mapHeight=485*fit,scale=sampleZoom*fit,iconScale=1/scale;
 const compact=detail&&mapWidth<500;
 const zoomSize=sampleOverlayScale(sampleZoom);
 // The two platform labels need room to remain visible together on a phone.
 const overlayScale=compact?1+(zoomSize-1)*0.18:zoomSize;
 const strokeScale=iconScale*overlayScale,hintHeight=16*overlayScale;
 const [left,top]=sampleViewBox(locatedStop?.id||station?.id,sampleZoom);
 const project=([x,y])=>[(x-left)*scale,(y-top)*scale];
 const segments=[],markers=[],labels=[],pins=[];
 const focused=R[focus];
 for(const l of lines){
  const r=R[l.id];
  for(let i=1;i<r.st.length;i++)segments.push([...project(xy(r.st[i-1])),...project(xy(r.st[i])),4*overlayScale+1]);
 }
 for(const [k,[wx,wy,n,metro]] of Object.entries(P)){
  const [x,y]=project([wx,wy]),current=k===station?.id,located=k===locatedStop?.id;
  const end=lines.some(l=>{const stops=R[l.id].st;return stops[0]===k||stops.at(-1)===k});
  const onFocus=focused?.st.includes(k), dim=!!focused&&!onFocus&&!current&&!located;
  const {name:label,subtitle}=stationNameParts(n);
  const hint=[subtitle,detail?directionHint(k):''].filter(Boolean).join(' · ');
  const major=Boolean(metro)||end;
  const font=(major?(compact?16:18):(compact?14:15))*overlayScale;
  pins.push({k,x,y,wx,wy,n,metro,current,located,end,dim,label,hint,font,major});
  markers.push({x,y,radius:located||current?12:7});
  if(!detail&&!current&&!located&&!onFocus&&!major)continue;
  if(x<0||x>mapWidth||y<0||y>mapHeight)continue;
  const width=Math.ceil(textWidth(label,font))+(metro?20*overlayScale:0);
  const hintWidth=[...hint].reduce((sum,c)=>sum+(/[\x20-\x7e]/.test(c)?7:11.5),0)*overlayScale;
  labels.push({id:k,x,y,width:Math.max(width,hintWidth)+5,height:font+7+(hint?hintHeight:0),gap:located||current?16:10,priority:located?-1:current?0:platformRoute[k]?2:onFocus?3:end?4:5});
 }
 const options={width:mapWidth,height:mapHeight,segments,markers,labels};
 let positions=layoutLabels(options);
 // Junctions can need short leaders for the selected stop and its opposite platform.
 for(let retry=0;retry<(compact?160:8);retry++){
  const missing=labels.filter(l=>(l.priority<=0||platformRoute[l.id])&&!positions.has(l.id));
  if(!missing.length)break;
  for(const l of missing){
   if(!compact){l.gap+=14;continue}
   // Try off-axis positions too. Several roads converge around the two central platforms.
   const [x,y]=project(xy(l.id)),angle=retry*2.399963,radius=10*Math.sqrt(retry+1);
   l.x=Math.max(0,Math.min(mapWidth,x+Math.cos(angle)*radius));l.y=Math.max(0,Math.min(mapHeight,y+Math.sin(angle)*radius));
  }
  positions=layoutLabels(options);
 }
 const ordered=focus?[...lines.filter(line=>line.id!==focus),...lines.filter(line=>line.id===focus)]:lines;
 document.querySelector('#lines').innerHTML=ordered.map(l=>{
  const r=R[l.id],path=outline(l.id);
  const arrows=r.st.slice(1).map((k,i)=>{const [a,b]=xy(r.st[i]),[c,d]=xy(k);return '<path d="m-3 -2 3 2 -3 2" pointer-events="none" fill="none" stroke="white" stroke-width="1.5" transform="translate('+(a+.64*(c-a))+' '+(b+.64*(d-b))+') scale('+iconScale+') rotate('+Math.atan2(d-b,c-a)*180/Math.PI+')"/>'}).join('');
  const draw=(points,dashed=false)=>'<polyline class="routepath" points="'+points+'" stroke="'+col(l.id)+'" stroke-width="'+5.5*strokeScale+'"'+(dashed?' stroke-dasharray="'+8*strokeScale+' '+5*strokeScale+'"':'')+'/>';
  const normal=r.detour?r.st.filter(k=>k!=='z').map(k=>xy(k).join(',')).join(' '):path;
  const changed=r.detour?draw([xy('j'),xy('z')].map(point=>point.join(',')).join(' '),true):'';
  return '<g class="rgroup" opacity="'+(focus&&focus!==l.id?.22:1)+'"><polyline class="routepath" points="'+path+'" stroke="var(--maplabel)" stroke-width="'+9*strokeScale+'"/>'+
   draw(normal)+changed+arrows+
   '<polyline class="routepath route-hit sample-hit" role="button" tabindex="0" aria-label="查看'+r.num+'路" data-route="'+l.id+'" points="'+path+'" stroke-width="'+18*strokeScale+'"/></g>';
 }).join('');
 document.querySelector('#pins').innerHTML=pins.map(({k,x,y,wx,wy,n,metro,current,located,end,dim,label,hint,font,major})=>{
  const b=positions.get(k),one=oneWayTo[k];
  const title=[n,P[k][4],directionHint(k),current?'当前站':'',located?'已定位':''].filter(Boolean).join('，');
  let caption='';
  if(b){
   const dx=b.x-x+2,dy=b.y-y+b.height-6-(hint?hintHeight:0);
   const onLeft=b.x+b.width<=x;
   const edge=onLeft?b.x+b.width-x-2:dx;
   const badgeX=onLeft?edge-textWidth(label,font)-19*overlayScale:dx;
   const mainX=edge+(!onLeft&&metro?19*overlayScale:0);
   const anchor=onLeft?' text-anchor="end"':'';
   const route=focus||lines.find(l=>R[l.id].st.includes(k))?.id;
   const color=(current||located)&&route?'fill:'+col(route)+';':'';
   caption='<text class="name" style="'+color+'font-weight:'+(major?700:500)+';font-size:'+font+'px" x="'+mainX+'" y="'+dy+'"'+anchor+'>'+esc(label)+'</text>';
   if(hint)caption+='<text class="name sample-subname" style="'+color+'font-size:'+11*overlayScale+'px" x="'+edge+'" y="'+(dy+hintHeight)+'"'+anchor+'>'+esc(hint)+'</text>';
   if(metro){const {line,color}=metroStops[metro];caption+='<g transform="translate('+badgeX+' '+(dy-12*overlayScale)+') scale('+overlayScale+')"><circle cx="8" cy="7" r="8" fill="'+color+'"/><text x="8" y="11" text-anchor="middle" font-size="11" fill="#fff">'+line+'</text></g>';}
   const ex=Math.max(b.x,Math.min(x,b.x+b.width))-x,ey=Math.max(b.y,Math.min(y,b.y+b.height))-y,len=Math.hypot(ex,ey);
   if(len>26)caption='<line x1="'+ex*12/len+'" y1="'+ey*12/len+'" x2="'+ex+'" y2="'+ey+'" stroke="var(--maptext)" stroke-width="1" pointer-events="none"/>'+caption;
  }
  return '<g class="stop '+(end?'end':'ordinary')+(current?' current':'')+(located?' located':'')+(one?' one':'')+'" role="button" tabindex="0" data-station="'+k+'" aria-label="'+esc(title)+'" transform="translate('+wx+' '+wy+') scale('+iconScale+')" opacity="'+(dim?.7:1)+'"><title>'+esc(title)+'</title><circle r="16" fill="transparent"/>'+
   (located?'<circle r="13" fill="none" stroke="var(--maptext)" stroke-width="2" stroke-dasharray="3 2"/>':'')+(current?'<circle class="halo" r="10"/>':'')+
   (one?'<path class="dot" d="M0 -7 7 0 0 7 -7 0Z"':'<circle class="dot'+(metroStops[k]?' metro-point':'')+'" r="5"')+' fill="'+(current||located?'var(--ui-accent)':'var(--maplabel)')+'" stroke="var(--ui-accent)" stroke-width="2"/>'+caption+'</g>';
 }).join('');
 document.querySelector('#routeBadges').innerHTML=detail?'':[
  ['B1',406,114],['B2',198,240],['B11',667,124],['20',178,370],
 ].map(([id,x,y])=>'<g class="line-tag" transform="translate('+x+' '+y+')" opacity="'+(focus&&R[focus].num!==id?.35:1)+'"><rect x="-17" y="-10" width="34" height="20" fill="'+col(id)+'"/><text y="5" text-anchor="middle">'+id+'</text></g>').join('');
}
