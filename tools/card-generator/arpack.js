// AR 카드 묶음: 화면의 설정(그림 종류·테두리·레벨·코스트·반짝)을 양식으로 삼아
// 3D 모델이 있는 키보마다 AR 인식용 카드 PNG와 MindAR 인식 데이터(.mind)를 만든다.
// 결과는 image-ar 앱의 계정 전용 카드 묶음(private/)·카드 묶음(zip) 가져오기와 같은 형식이다.
const AR_WIDTH=700;                                 // 카드 PNG 폭. 높이는 원본 카드 비율(300×460)을 따른다
const AR_HEIGHT=Math.round(460*AR_WIDTH/300);       // 1073
const MIND_SIDE=640;                                // 앱(js/compile.js)과 같은 컴파일 크기
const MINDAR_URL='https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image.prod.js';

/** 카드 한 장을 AR용으로 그린다. 편성 버튼·선택 외곽선은 빼고 카드 바깥 여백은 잘라 낸다. */
async function renderARCard(s){
 const k=AR_WIDTH/300,full=document.createElement('canvas');full.width=Math.round(340*k);full.height=Math.round(510*k);
 await renderer.render(full,{...s,selected:false,remove:false},.35);
 const out=document.createElement('canvas');out.width=AR_WIDTH;out.height=AR_HEIGHT;
 out.getContext('2d').drawImage(full,20*k,30*k,300*k,460*k,0,0,AR_WIDTH,AR_HEIGHT);return out;
}

let mindar;
async function compileMind(card,onProgress){
 mindar||=import(MINDAR_URL).catch(e=>{mindar=null;throw new Error('MindAR를 불러오지 못했습니다(인터넷 연결 필요): '+e.message)});
 const {Compiler}=await mindar,c=document.createElement('canvas'),r=Math.min(1,MIND_SIDE/Math.max(card.width,card.height));
 c.width=Math.round(card.width*r);c.height=Math.round(card.height*r);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(card,0,0,c.width,c.height);
 const compiler=new Compiler(),data=await compiler.compileImageTargets([c],onProgress),t=data.at(0);
 return {bytes:compiler.exportData(),points:t?.trackingData?.at(0)?.points?.length??0};
}

const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(b){let c=0xffffffff;for(let i=0;i<b.length;i++)c=crcTable[(c^b[i])&255]^(c>>>8);return(c^0xffffffff)>>>0}
/** 압축하지 않는 zip(파일 이름 UTF-8). */
function makeZip(entries){const enc=new TextEncoder(),parts=[],dirs=[];let offset=0;
 for(const e of entries){const name=enc.encode(e.name),crc=crc32(e.data),l=new DataView(new ArrayBuffer(30));
  l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint32(14,crc,true);l.setUint32(18,e.data.length,true);l.setUint32(22,e.data.length,true);l.setUint16(26,name.length,true);
  parts.push(new Uint8Array(l.buffer),name,e.data);const d=new DataView(new ArrayBuffer(46));
  d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,crc,true);d.setUint32(20,e.data.length,true);d.setUint32(24,e.data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
  dirs.push(new Uint8Array(d.buffer),name);offset+=30+name.length+e.data.length}
 const size=dirs.reduce((n,p)=>n+p.length,0),end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,size,true);end.setUint32(16,offset,true);
 return new Blob([...parts,...dirs,new Uint8Array(end.buffer)],{type:'application/zip'});
}

const pngBytes=c=>fetch(c.toDataURL('image/png')).then(r=>r.arrayBuffer()).then(b=>new Uint8Array(b));   // toBlob은 창이 가려지면 밀린다
const baseName=p=>String(p).split(/[\\/]/).pop();

/** 생성기 서버가 아는 3D 모델 목록(azur-kibo-models/catalog.json). */
async function modelCatalog(){const r=await fetch('models/catalog.json',{cache:'no-store'});if(!r.ok)throw new Error('3D 모델 목록을 읽지 못했습니다. npm run cards:studio로 연 생성기에서만 묶음을 만들 수 있습니다(모델 폴더: AZUR_MODELS).');return r.json()}

/**
 * 묶음 만들기. template: 화면 설정. 키보마다 이름·속성은 그 키보 것으로 바꾼다.
 * @returns {{ files: {name:string,data:Uint8Array}[], cards: object[], failed: string[] }}
 */
async function buildARPack(template,{onStep=()=>{},withMind=true}={}){
 const models=await modelCatalog(),files=[],cards=[],failed=[];
 for(const [i,m] of models.entries()){
  const p=DATA.catalog.find(p=>p.id===m.id);if(!p){failed.push(m.name+': 생성기 자료에 없는 키보');continue}
  const alt=template.alternate&&p.alternate.length===2&&!p.missingAlternate.length;
  const s={...template,id:p.id,alternate:alt,element:p.elements[0]||9,name:alt?(p.alternateName||'이색 '+p.name):p.name};
  const base=String(m.number).padStart(2,'0')+'_'+m.name;
  try{
   onStep(i,models.length,m.name+' 그리는 중');const canvas=await renderARCard(s);files.push({name:base+'.png',data:await pngBytes(canvas)});
   const card={name:m.name,number:m.number,element:DATA.elements[s.element]?.name??null,variant:alt?'alternate':'normal',target:base+'.png',mind:null,model:'models/'+baseName(m.file),sourceId:p.id};
   if(withMind){onStep(i,models.length,m.name+' 인식 데이터 만드는 중');const mind=await compileMind(canvas,()=>{});files.push({name:base+'.mind',data:new Uint8Array(mind.bytes)});card.mind=base+'.mind';card.points=mind.points}
   cards.push(card);
  }catch(e){failed.push(m.name+': '+e.message)}
 }
 const manifest={version:1,size:[AR_WIDTH,AR_HEIGHT],generator:'tools/card-generator',template:{alternate:!!template.alternate,frame:template.frame,flash:!!template.flash,level:template.level,cost:template.cost??null},cards};
 files.push({name:'cards.json',data:new TextEncoder().encode(JSON.stringify(manifest,null,2))});
 return {files,cards,failed,models};
}

/** 생성기 서버의 묶음 폴더(private/card-generator/ar-pack/)에 쓴다. */
async function savePackToProject(files){
 for(const f of files){const r=await fetch('ar-pack/'+encodeURIComponent(f.name),{method:'PUT',body:f.data,headers:{'X-Card-Generator':'1'}});if(!r.ok)throw new Error(f.name+' 저장 실패('+r.status+')')}
}

async function addModels(files,models){
 for(const m of models){const r=await fetch('models/'+encodeURIComponent(baseName(m.file)));if(!r.ok)throw new Error(m.name+' 모델을 읽지 못했습니다.');files.push({name:baseName(m.file),data:new Uint8Array(await r.arrayBuffer())})}
}

window.renderARCard=renderARCard;window.buildARPack=buildARPack;window.makeZip=makeZip;

// 화면 연결
(()=>{const $=id=>document.getElementById(id);if(!$('pack-run'))return;let busy=false;
 const status=t=>{$('pack-status').textContent=t};
 $('pack-one').onclick=async()=>{try{const c=await renderARCard({...window.cardState});const a=document.createElement('a');a.download='ar-'+window.cardState.id+'.png';a.href=c.toDataURL('image/png');a.click()}catch(e){status(e.message)}};
 $('pack-run').onclick=async()=>{if(busy)return;busy=true;$('pack-run').disabled=true;const t0=performance.now();
  try{const r=await buildARPack({...window.cardState},{withMind:$('pack-mind').checked,onStep:(i,n,text)=>{$('pack-progress').max=n;$('pack-progress').value=i;status(`${i+1}/${n} ${text}`)}});
   $('pack-progress').value=$('pack-progress').max;
   if($('pack-project').checked){status('프로젝트 폴더에 저장하는 중');await savePackToProject(r.files)}
   if($('pack-zip').checked){const files=[...r.files];if($('pack-models').checked){status('모델을 넣는 중');await addModels(files,r.models)}const a=document.createElement('a');a.download='ar-cards-'+r.cards.length+'.zip';a.href=URL.createObjectURL(makeZip(files));a.click()}
   const sec=Math.round((performance.now()-t0)/1000);status(`${r.cards.length}장을 만들었습니다(${sec}초).`+(r.failed.length?' 실패: '+r.failed.join(' / '):'')+($('pack-project').checked?' 다음: npm run cards:pack':''));
   window.lastARPack={cards:r.cards,failed:r.failed,seconds:sec};
  }catch(e){status(e.message);window.lastARPack={error:e.message}}finally{busy=false;$('pack-run').disabled=false}};
})();
