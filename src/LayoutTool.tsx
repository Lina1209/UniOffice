import { useEffect, useRef, useState, type PointerEvent } from "react";
import { PDFDocument } from "pdf-lib";
import { loadLocalProject, saveLocalProject } from "./projectStorage";
import { saveFileAs } from "./fileActions";
import AIAssistant from "./AIAssistant";
import { consumeAssetForEditor } from "./assetHandoff";
import { saveBlobToSharedLibrary } from "./sharedAssetStorage";
import { saveInterchangePackageToLibrary } from "./interchange";
import { isLayoutImageImportFileSizeAllowed, isValidLayoutProject } from "./layoutProjectValidation";
import { clampLayoutPosition, getLayoutPageDimensions } from "./layoutGeometry";
import "./tools.css";

type Block = { id:number; type:"text"|"image"; text:string; src?:string; imageFit?:"contain"|"cover"|"fill"; x:number; y:number; width:number; height:number; page:number; fontSize:number; color:string; align:"left"|"center"|"right"; fontFamily?:string; fontWeight?: "normal"|"bold"; fontStyle?: "normal"|"italic" };
const initial:Block[]=[
 {id:1,type:"text",text:"Заголовок публикации",x:54,y:55,width:480,height:90,page:1,fontSize:28,color:"#202b42",align:"left"},
 {id:2,type:"text",text:"Добавьте сюда текст вашей книги, журнала или каталога. Создавайте блоки, меняйте оформление и размещайте материалы на странице.",x:54,y:155,width:480,height:180,page:1,fontSize:15,color:"#354158",align:"left"}
];

export default function LayoutTool(){
 const [blocks,setBlocks]=useState<Block[]>(initial);
 const blockIdCounter=useRef(Date.now());
 const nextBlockId=()=>{blockIdCounter.current=Math.max(blockIdCounter.current+1,Date.now());return blockIdCounter.current;};
 const [selected,setSelected]=useState<number|null>(1);
 const [page,setPage]=useState(1);
 const [pageCount,setPageCount]=useState(1);
 const [columns,setColumns]=useState(1);
 const [pageSize,setPageSize]=useState<"A4"|"A5"|"Letter">("A4");
 const [pageOrientation,setPageOrientation]=useState<"portrait"|"landscape">("portrait");
 const [showGrid,setShowGrid]=useState(false);
 const [showGuides,setShowGuides]=useState(false);
 const [bleedInset,setBleedInset]=useState(18);
 const [marginInset,setMarginInset]=useState(42);
 const [dragging,setDragging]=useState<number|null>(null);
 const [resizing,setResizing]=useState<{id:number;startX:number;startY:number;width:number;height:number;ratio:number}|null>(null);
 const [lockRatio,setLockRatio]=useState(true);
 const [projectTitle,setProjectTitle]=useState("Без названия");
 const [saveState,setSaveState]=useState("Загрузка проекта…");
 const [ready,setReady]=useState(false);
 const projectInput=useRef<HTMLInputElement>(null);
 const pageRef=useRef<HTMLDivElement>(null);
 const imageInput=useRef<HTMLInputElement>(null);

 const active=blocks.find(b=>b.id===selected);
 const pageDimensions=()=>getLayoutPageDimensions(pageSize,pageOrientation);
 const projectData=()=>({format:"unilayout-project-v1",title:projectTitle,blocks,pageCount,columns,bleedInset,marginInset,pageSize,pageOrientation,updatedAt:new Date().toISOString()});
 useEffect(()=>{let cancelled=false;(async()=>{try{const saved=await loadLocalProject<any>("unilayout:current");if(cancelled)return;if(isValidLayoutProject(saved)){blockIdCounter.current=Math.max(blockIdCounter.current,...saved.blocks.map((block:any)=>block.id+1));setBlocks(saved.blocks);setSelected(saved.blocks[0]?.id ?? null);setPageCount(Math.max(1,Number(saved.pageCount)||1));setPage(1);setColumns([1,2,3].includes(saved.columns)?saved.columns:1);setPageSize(["A4","A5","Letter"].includes(saved.pageSize)?saved.pageSize:"A4");setPageOrientation(saved.pageOrientation==="landscape"?"landscape":"portrait");setBleedInset(Number.isFinite(saved.bleedInset)?Math.max(0,Math.min(120,saved.bleedInset)):18);setMarginInset(Number.isFinite(saved.marginInset)?Math.max(0,Math.min(160,saved.marginInset)):42);setProjectTitle(typeof saved.title==="string"?saved.title:"Без названия");setSaveState("Восстановлен предыдущий проект");}else setSaveState("Новый проект");}catch{setSaveState("Автосохранение недоступно");}finally{if(!cancelled)setReady(true)}})();return()=>{cancelled=true}},[]);
 useEffect(()=>{if(!ready)return;setSaveState("Сохранение…");const timer=window.setTimeout(()=>{saveLocalProject("unilayout:current",projectData()).then(()=>setSaveState("Сохранено автоматически")).catch(()=>setSaveState("Не удалось сохранить автоматически"));},650);return()=>window.clearTimeout(timer)},[ready,blocks,pageCount,columns,projectTitle,bleedInset,marginInset,pageSize,pageOrientation]);
 async function saveCurrentProject(){try{await saveLocalProject("unilayout:current",projectData());setSaveState("Сохранено");}catch{setSaveState("Ошибка сохранения");}}
 async function saveInterchangeToLibrary(){try{const savedName=await saveInterchangePackageToLibrary("layout",projectTitle,projectData());setSaveState("Пакет сохранён: "+savedName);}catch(error){setSaveState(error instanceof Error?error.message:"Не удалось сохранить пакет UniOffice");}}
 async function saveProjectFile(){try{const blob=new Blob([JSON.stringify(projectData(),null,2)],{type:"application/json"});const result=await saveFileAs(blob,(projectTitle||"unilayout-project").replace(/[^a-zа-яё0-9-_]+/gi,"-")+".unilayout.json");setSaveState(result==="cancelled"?"Сохранение отменено":"Файл проекта сохранён");}catch{setSaveState("Не удалось сохранить проект UniLayout");}}
 function openProjectFile(file:File){if(file.size>100*1024*1024){alert("Файл проекта слишком большой (максимум 100 МБ).");return}const reader=new FileReader();reader.onerror=()=>alert("Не удалось прочитать файл проекта.");reader.onabort=()=>alert("Чтение файла проекта отменено.");reader.onload=()=>{try{const data=JSON.parse(String(reader.result||""));if(!isValidLayoutProject(data))throw new Error("Файл не является корректным проектом UniLayout.");blockIdCounter.current=Math.max(blockIdCounter.current,...data.blocks.map((block:any)=>block.id+1));setBlocks(data.blocks);setSelected(data.blocks[0]?.id ?? null);setPageCount(Math.max(1,Number(data.pageCount)||1));setPage(1);setColumns([1,2,3].includes(data.columns)?data.columns:1);setBleedInset(Number.isFinite(data.bleedInset)?Math.max(0,Math.min(120,data.bleedInset)):18);setMarginInset(Number.isFinite(data.marginInset)?Math.max(0,Math.min(160,data.marginInset)):42);setPageSize(["A4","A5","Letter"].includes(data.pageSize)?data.pageSize:"A4");setPageOrientation(data.pageOrientation==="landscape"?"landscape":"portrait");setProjectTitle(typeof data.title==="string"?data.title:"Без названия");setSaveState("Проект открыт");}catch(e){alert(e instanceof Error?e.message:"Не удалось открыть проект.")}};reader.readAsText(file)}
 function addText(){const id=nextBlockId();setBlocks(b=>[...b,{id,type:"text",text:"Новый текстовый блок",x:54,y:220,width:450,height:110,page,fontSize:16,color:"#263044",align:"left"}]);setSelected(id)}
 function importLayeredSvg(file?:File){
  if(!file)return;
  if(file.size>30*1024*1024){window.alert("SVG превышает 30 МБ.");return;}
  const reader=new FileReader();
  reader.onerror=()=>window.alert("Не удалось прочитать SVG.");reader.onabort=()=>window.alert("Чтение SVG отменено.");
  reader.onload=()=>{
   try{
    const xml=new DOMParser().parseFromString(String(reader.result||""),"image/svg+xml");
    const root=xml.documentElement;
    if(xml.querySelector("parsererror")||root.localName!=="svg")throw new Error("Некорректный SVG.");
    const raw=(root.getAttribute("viewBox")||"").trim().split(/[ ,]+/).map(Number);
    const w=parseFloat(root.getAttribute("width")||"595"),h=parseFloat(root.getAttribute("height")||"842");
    const vb=raw.length===4&&raw.every(Number.isFinite)&&raw[2]>0&&raw[3]>0?raw:[0,0,Math.max(1,w),Math.max(1,h)];
    const dimensions=pageDimensions(),scale=Math.min(dimensions.width/vb[2],dimensions.height/vb[3]);
    const ox=(dimensions.width-vb[2]*scale)/2,oy=(dimensions.height-vb[3]*scale)/2;
    const baseId=blocks.reduce((max,block)=>Math.max(max,block.id),0),imported:Block[]=[];
    const styleValue=(node:Element,name:string)=>{let current:Element|null=node;while(current){const inline=current.getAttribute("style")?.split(";").map(part=>part.trim()).find(part=>part.startsWith(name+":"))?.slice(name.length+1).trim();const value=inline||current.getAttribute(name);if(value)return value;current=current.parentElement;}return "";};
    Array.from(root.querySelectorAll("image,text")).slice(0,300).forEach((node,index)=>{
     const num=(name:string,fallback:number)=>{const value=parseFloat(styleValue(node,name));return Number.isFinite(value)?value:fallback};
     const id=baseId+index+1;
     if(node.localName==="image"){
      const src=node.getAttribute("href")||node.getAttributeNS("http://www.w3.org/1999/xlink","href")||"";
      if(!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(src))return;
      imported.push({id,type:"image",text:"Импортированное изображение",src,imageFit:"contain",x:ox+(num("x",0)-vb[0])*scale,y:oy+(num("y",0)-vb[1])*scale,width:Math.max(20,num("width",120)*scale),height:Math.max(20,num("height",100)*scale),page,fontSize:16,color:"#263044",align:"left"});
     }else{
       const size=Math.max(8,Math.min(96,num("font-size",24)*scale)),x=ox+(num("x",0)-vb[0])*scale,y=oy+(num("y",24)-vb[1])*scale-size;
       const tspans=Array.from(node.querySelectorAll(":scope > tspan"));
       const textContent=(tspans.length?tspans.map(span=>(span.textContent||"").trim()).join("\n"):(node.textContent||"").trim()).replace(/\n{3,}/g,"\n\n");
       if(!textContent)return;
      const rawFill=styleValue(node,"fill")||"#263044";
      const color=/^#[0-9a-f]{3,8}$/i.test(rawFill)||/^rgba?\([\d\s.,%]+\)$/i.test(rawFill)||/^(black|white|red|blue|green|gray|grey|transparent)$/i.test(rawFill)?rawFill:"#263044";
      const requestedFont=styleValue(node,"font-family").replace(/["']/g,"").trim()||"Arial";
      const fontFamily=["Arial","sans-serif","serif","Georgia","Times New Roman","Verdana","Courier New"].includes(requestedFont)?requestedFont:"Arial";
      const fontWeight=/^(bold|[6-9]00)$/i.test(styleValue(node,"font-weight"))?"bold":"normal";
      const fontStyle=styleValue(node,"font-style")==="italic"?"italic":"normal";
      const textAnchor=styleValue(node,"text-anchor");
      const align:Block["align"]=textAnchor==="middle"?"center":textAnchor==="end"?"right":"left";
      imported.push({id,type:"text",text:textContent,x,y,width:Math.max(100,Math.min(dimensions.width-24,Math.max(100,textContent.length*size*.58))),height:Math.max(40,size*Math.max(1,textContent.split("\n").length)*1.35),page,fontSize:size,color,align,fontFamily,fontWeight,fontStyle});
     }
    });
    if(!imported.length && root.querySelector("path,rect,circle,ellipse,line,polygon,polyline,use")) {
     // Preserve vector-only artwork from UniVector as a scalable SVG image block.
     // Strip executable/remote content before embedding the SVG into the project.
     const safeRoot=root.cloneNode(true) as Element;
     safeRoot.querySelectorAll("script,foreignObject,iframe,object,embed,audio,video,style").forEach(element=>{
      if(element.localName!=="style" || /@import|url\(\s*https?:/i.test(element.textContent||""))element.remove();
     });
     Array.from([safeRoot,...Array.from(safeRoot.querySelectorAll("*"))]).forEach(element=>{
      Array.from(element.attributes).forEach(attribute=>{
       const name=attribute.name.toLowerCase(),value=attribute.value.trim();
       if(name.startsWith("on")){element.removeAttribute(attribute.name);return;}
       if((name==="href"||name==="xlink:href") && value && !value.startsWith("#") && !/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(value)){
        if(element.localName==="image")element.remove();else element.removeAttribute(attribute.name);
       }
       if(name==="style" && /url\(\s*(?!#)/i.test(value))element.removeAttribute(attribute.name);
      });
     });
     const serialized=new XMLSerializer().serializeToString(safeRoot);
     const bytes=new TextEncoder().encode(serialized);let binary="";
     for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
     const src="data:image/svg+xml;base64,"+btoa(binary);
     const id=baseId+1;
     imported.push({id,type:"image",text:"Векторный объект SVG",src,imageFit:"contain",x:ox,y:oy,width:vb[2]*scale,height:vb[3]*scale,page,fontSize:16,color:"#263044",align:"left"});
    }
    if(!imported.length)throw new Error("В SVG нет встроенных изображений, текстовых или поддерживаемых векторных объектов для переноса.");
    blockIdCounter.current=Math.max(blockIdCounter.current,...imported.map(block=>block.id+1));setBlocks(current=>[...current,...imported]);setSelected(imported[0].id);setSaveState("Импортировано объектов: "+imported.length);
   }catch(error){window.alert(error instanceof Error?error.message:"Не удалось импортировать SVG.");}
  };
  reader.readAsText(file);
 }
 useEffect(() => {
  if (!ready) return;
  const consumePending = async () => {
   const file = await consumeAssetForEditor("layout");
   if (file) {
    if (/\.unilayout\.json$/i.test(file.name)) openProjectFile(file);
    else importLayeredSvg(file);
   }
  };
  void consumePending();
  const onNavigate = (event: Event) => {
   if ((event as CustomEvent<{ target?: string }>).detail?.target === "layout") void consumePending();
  };
  window.addEventListener("unioffice:navigate-editor", onNavigate);
  return () => window.removeEventListener("unioffice:navigate-editor", onNavigate);
 }, [ready]);

 function addImage(file?:File){if(!file)return;if(!isLayoutImageImportFileSizeAllowed(file.size)){window.alert("Изображение должно быть размером от 1 байта до 20 МБ.");return;}const reader=new FileReader();reader.onerror=()=>window.alert("Не удалось прочитать изображение.");reader.onabort=()=>window.alert("Чтение изображения отменено.");reader.onload=()=>{const id=nextBlockId();setBlocks(b=>[...b,{id,type:"image",text:file.name,src:String(reader.result),imageFit:"contain",x:65,y:260,width:260,height:190,page,fontSize:16,color:"#263044",align:"left"}]);setSelected(id)};reader.readAsDataURL(file)}
 function patch(id:number,changes:Partial<Block>){setBlocks(list=>list.map(b=>b.id===id?{...b,...changes}:b))}
 function startDrag(e:PointerEvent<HTMLDivElement>,b:Block){if((e.target as HTMLElement).closest("textarea,button,input"))return;e.preventDefault();setSelected(b.id);setDragging(b.id);(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)}
 function moveDrag(e:React.PointerEvent<HTMLDivElement>){
  if(!pageRef.current)return;
  const rect=pageRef.current.getBoundingClientRect();
  const dimensions=pageDimensions();
  const scaleX=rect.width/dimensions.width;
  const scaleY=rect.height/dimensions.height;
  if(resizing){
   const dx=(e.clientX-resizing.startX)/scaleX;
   const dy=(e.clientY-resizing.startY)/scaleY;
   let width=Math.max(40,Math.min(dimensions.width-40,resizing.width+dx));
   let height=Math.max(20,Math.min(dimensions.height-20,resizing.height+dy));
   if(lockRatio){
    const ratio=resizing.ratio||1;
    if(Math.abs(dx)>=Math.abs(dy))height=Math.max(20,Math.min(dimensions.height-20,width/ratio));
    else width=Math.max(40,Math.min(dimensions.width-40,height*ratio));
   }
   patch(resizing.id,{width,height});
   return;
  }
  if(dragging===null)return;
  const b=blocks.find(x=>x.id===dragging);
  if(!b)return;
  patch(dragging,{
   x:Math.max(0,Math.min(dimensions.width-b.width,(e.clientX-rect.left)/scaleX-b.width/2)),
   y:Math.max(0,Math.min(dimensions.height-b.height,(e.clientY-rect.top)/scaleY-14))
  });
 }
 function distributeColumns(){const items=blocks.filter(b=>b.page===page&&b.type==="text");if(!items.length)return;const dimensions=pageDimensions();const margin=Math.min(54,dimensions.width*.09);const gap=18;const colWidth=(dimensions.width-margin*2-(columns-1)*gap)/columns;setBlocks(all=>all.map(b=>{if(b.page!==page||b.type!=="text")return b;const index=items.findIndex(x=>x.id===b.id);const col=index%columns;const row=Math.floor(index/columns);return {...b,x:margin+col*(colWidth+gap),y:Math.min(dimensions.height-b.height,55+row*190),width:colWidth}}))}
 function duplicatePage(){
  const nextPage=pageCount+1;
  const source=blocks.filter(block=>block.page===page);
  const dimensions=pageDimensions();
  const copies=source.map(block=>({...block,id:nextBlockId(),page:nextPage,...clampLayoutPosition(block.x,block.y,block.width,block.height,dimensions.width,dimensions.height,8)}));
  setBlocks(current=>[...current,...copies]);setPageCount(nextPage);setPage(nextPage);setSelected(copies[0]?.id||0);
 }
 function deleteCurrentPage(){
  if(pageCount<=1)return;
  if(!window.confirm("Удалить страницу "+page+" вместе со всеми её блоками?"))return;
  setBlocks(current=>current.filter(block=>block.page!==page).map(block=>block.page>page?{...block,page:block.page-1}:block));
  const nextCount=pageCount-1;setPageCount(nextCount);setPage(Math.min(page,nextCount));setSelected(0);
 }
 function duplicateSelectedBlock(){
  if(!active||active.page!==page)return;
  const dimensions=pageDimensions();
  const copy={...active,id:nextBlockId(),...clampLayoutPosition(active.x,active.y,active.width,active.height,dimensions.width,dimensions.height,14)};
  setBlocks(current=>[...current,copy]);setSelected(copy.id);
 }
 function changeStack(direction:"forward"|"backward"){
  if(!active||active.page!==page)return;
  setBlocks(current=>{const indices=current.map((b,i)=>b.page===page?i:-1).filter(i=>i>=0);const index=indices.indexOf(current.findIndex(b=>b.id===active.id));const next=index+(direction==="forward"?1:-1);if(index<0||next<0||next>=indices.length)return current;const copy=[...current];const a=indices[index],b=indices[next];[copy[a],copy[b]]=[copy[b],copy[a]];return copy});
 }
 function exportCurrentPageSvg(){
  const dimensions=pageDimensions();
  const esc=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const pageBlocks=blocks.filter(block=>block.page===page);
  const elements=pageBlocks.map(block=>{
   if(block.type==="text"){
    const anchor=block.align==="center"?"middle":block.align==="right"?"end":"start";
    const x=block.x+(block.align==="center"?block.width/2:block.align==="right"?block.width-6:6);
    const maxChars=Math.max(1,Math.floor((block.width-12)/(block.fontSize*.56)));
    const lines:string[]=[];
    for(const paragraph of block.text.split(/\r?\n/)){
     let line="";
     for(const word of paragraph.split(/\s+/)){
      const candidate=line?line+" "+word:word;
      if(line&&candidate.length>maxChars){lines.push(line);line=word;}else line=candidate;
     }
     lines.push(line);
    }
    return `<text x="${x}" y="${block.y+block.fontSize}" fill="${esc(block.color)}" font-family="${esc(block.fontFamily||"Arial")}" font-weight="${block.fontWeight||"normal"}" font-style="${block.fontStyle||"normal"}" font-size="${block.fontSize}" text-anchor="${anchor}">${lines.map((line,index)=>`<tspan x="${x}" dy="${index===0?0:block.fontSize*1.45}">${esc(line)}</tspan>`).join("")}</text>`;
   }
   if(block.type==="image"&&block.src){
    const fit=block.imageFit==="contain"?"xMidYMid meet":block.imageFit==="cover"?"xMidYMid slice":"none";
    return `<image x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" href="${esc(block.src)}" preserveAspectRatio="${fit}"/>`;
   }
   return "";
  }).join("");
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${dimensions.width}" height="${dimensions.height}" viewBox="0 0 ${dimensions.width} ${dimensions.height}">${elements}</svg>`;
  const blob=new Blob([svg],{type:"image/svg+xml;charset=utf-8"});
  const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download=`unilayout-page-${page}.svg`;link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function savePageSvgToLibrary(){
  const dimensions=pageDimensions();
  const esc=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const pageBlocks=blocks.filter(block=>block.page===page);
  const elements=pageBlocks.map(block=>{
   if(block.type==="text"){
    const anchor=block.align==="center"?"middle":block.align==="right"?"end":"start";
    const x=block.x+(block.align==="center"?block.width/2:block.align==="right"?block.width-6:6);
    const maxChars=Math.max(1,Math.floor((block.width-12)/(block.fontSize*.56)));
    const lines:string[]=[];
    for(const paragraph of block.text.split(/\r?\n/)){let line="";for(const word of paragraph.split(/\s+/)){const candidate=line?line+" "+word:word;if(line&&candidate.length>maxChars){lines.push(line);line=word;}else line=candidate;}lines.push(line);}
    return `<text x="${x}" y="${block.y+block.fontSize}" fill="${esc(block.color)}" font-family="${esc(block.fontFamily||"Arial")}" font-weight="${block.fontWeight||"normal"}" font-style="${block.fontStyle||"normal"}" font-size="${block.fontSize}" text-anchor="${anchor}">${lines.map((line,index)=>`<tspan x="${x}" dy="${index===0?0:block.fontSize*1.45}">${esc(line)}</tspan>`).join("")}</text>`;
   }
   if(block.type==="image"&&block.src){const fit=block.imageFit==="contain"?"xMidYMid meet":block.imageFit==="cover"?"xMidYMid slice":"none";return `<image x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" href="${esc(block.src)}" preserveAspectRatio="${fit}"/>`;}
   return "";
  }).join("");
  const svgText=`<svg xmlns="http://www.w3.org/2000/svg" width="${dimensions.width}" height="${dimensions.height}" viewBox="0 0 ${dimensions.width} ${dimensions.height}">${elements}</svg>`;
  try{await saveBlobToSharedLibrary(new Blob([svgText],{type:"image/svg+xml;charset=utf-8"}),`unilayout-page-${page}.svg`);setSaveState("SVG страницы добавлен в общую библиотеку");}
  catch(error){window.alert(error instanceof Error?error.message:"Не удалось сохранить SVG в библиотеку.");}
 }
 async function exportPdf(){
  try{
   const pdf=await PDFDocument.create();
   const dimensions=pageDimensions();
   const pageWidth=dimensions.width*.75,pageHeight=dimensions.height*.75;
   const pages=Array.from({length:pageCount},()=>pdf.addPage([pageWidth,pageHeight]));
   for(const block of blocks){
    const target=pages[Math.max(0,Math.min(pageCount-1,block.page-1))];
    const x=block.x*.75,y=pageHeight-(block.y+block.height)*.75,w=block.width*.75,h=block.height*.75;
    if(block.type==="image"&&block.src){
     const source=new Image();source.src=block.src;await source.decode();
     const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.ceil(block.width*2));canvas.height=Math.max(1,Math.ceil(block.height*2));
     const ctx=canvas.getContext("2d");if(!ctx)continue;
     const sx=source.naturalWidth,sy=source.naturalHeight;
     if(block.imageFit==="contain"){const scale=Math.min(canvas.width/sx,canvas.height/sy);const dw=sx*scale,dh=sy*scale;ctx.drawImage(source,(canvas.width-dw)/2,(canvas.height-dh)/2,dw,dh);}
     else if(block.imageFit==="cover"){const scale=Math.max(canvas.width/sx,canvas.height/sy);const sw=canvas.width/scale,sh=canvas.height/scale;ctx.drawImage(source,(sx-sw)/2,(sy-sh)/2,sw,sh,0,0,canvas.width,canvas.height);}
     else ctx.drawImage(source,0,0,canvas.width,canvas.height);
     const png=await new Promise<Uint8Array>((resolve,reject)=>canvas.toBlob(async blob=>{if(!blob){reject(new Error("Не удалось подготовить изображение"));return;}resolve(new Uint8Array(await blob.arrayBuffer()));},"image/png"));
     const embedded=await pdf.embedPng(png);target.drawImage(embedded,{x,y,width:w,height:h});
     continue;
    }
    if(block.type==="text"){
     const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.ceil(block.width*2));canvas.height=Math.max(1,Math.ceil(block.height*2));
     const ctx=canvas.getContext("2d");if(!ctx)continue;
     ctx.scale(2,2);ctx.fillStyle=block.color;ctx.font=`${block.fontStyle==="italic"?"italic ":""}${block.fontWeight==="bold"?"bold ":""}${block.fontSize}px ${block.fontFamily||"Arial"}, sans-serif`;ctx.textBaseline="top";ctx.textAlign=block.align;
     const lines:string[]=[];for(const paragraph of block.text.split(/\r?\n/)){let line="";for(const word of paragraph.split(/\s+/)){const next=line?line+" "+word:word;if(line&&ctx.measureText(next).width>Math.max(20,block.width-12)){lines.push(line);line=word}else line=next;}lines.push(line);}
     const lineHeight=block.fontSize*1.45;const anchor=block.align==="center"?block.width/2:block.align==="right"?block.width-6:6;
     lines.forEach((line,index)=>{if(index*lineHeight<block.height)ctx.fillText(line,anchor,index*lineHeight,Math.max(20,block.width-12));});
     const png=await new Promise<Uint8Array>((resolve,reject)=>canvas.toBlob(async blob=>{if(!blob){reject(new Error("Не удалось подготовить текст"));return;}resolve(new Uint8Array(await blob.arrayBuffer()));},"image/png"));
     const image=await pdf.embedPng(png);target.drawImage(image,{x,y,width:w,height:h});
    }
   }
   const bytes=await pdf.save();const pdfBuffer=new ArrayBuffer(bytes.byteLength);new Uint8Array(pdfBuffer).set(bytes);const result=await saveFileAs(new Blob([pdfBuffer],{type:"application/pdf"}),`${(projectTitle||"unilayout").replace(/[^a-zа-яё0-9-_]+/gi,"-")}.pdf`);
   setSaveState(result==="cancelled"?"Экспорт PDF отменён":"PDF экспортирован");
  }catch(error){alert(error instanceof Error?"Не удалось создать PDF: "+error.message:"Не удалось создать PDF.");}
 }
 return <div className="tool-wrap">
  <AIAssistant module="layout" context={"Проект: "+projectTitle+"\nТекущая страница: "+page+" из "+pageCount+"\nОбъекты:\n"+blocks.filter(b=>b.page===page).map(b=>b.type+": "+b.text).join("\n")} onApply={action=>{if(action.type==="add_text_block"&&typeof action.text==="string"){const id=nextBlockId();setBlocks(current=>[...current,{id,type:"text",text:action.text!,x:54,y:Math.min(650,180+blocks.filter(b=>b.page===page).length*24),width:450,height:120,page,fontSize:16,color:"#263044",align:"left"}]);setSelected(id);}}}/>\n  <div className="toolbar-line">
   <label className="tool-hint">Формат <select className="tool-input" value={pageSize} onChange={e=>setPageSize(e.target.value as "A4"|"A5"|"Letter")}><option value="A4">A4</option><option value="A5">A5</option><option value="Letter">Letter</option></select></label>
   <label className="tool-hint">Ориентация <select className="tool-input" value={pageOrientation} onChange={e=>setPageOrientation(e.target.value as "portrait"|"landscape")}><option value="portrait">Книжная</option><option value="landscape">Альбомная</option></select></label>
   <button className="tool-btn primary" onClick={addText}>＋ Текстовый блок</button>
   <button className="tool-btn" onClick={()=>imageInput.current?.click()}>＋ Изображение</button>
   <button className="tool-btn" onClick={()=>document.getElementById("layout-svg-import")?.click()}>Импорт слоёв из UniPhoto (SVG)</button>
   <input id="layout-svg-import" hidden type="file" accept=".svg,image/svg+xml" onChange={e=>{importLayeredSvg(e.target.files?.[0]);e.currentTarget.value=""}}/>
   <input ref={imageInput} hidden type="file" accept="image/*" onChange={e=>{addImage(e.target.files?.[0]);e.currentTarget.value=""}}/>
   <button className="tool-btn" onClick={()=>{const n=pageCount+1;setPageCount(n);setPage(n)}}>＋ Страница</button>
   <button className="tool-btn" onClick={duplicatePage}>Дублировать страницу</button>
   <button className="tool-btn danger" disabled={pageCount<=1} onClick={deleteCurrentPage}>Удалить страницу</button>
   <button className="tool-btn" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>← Предыдущая</button>
   <button className="tool-btn" disabled={page>=pageCount} onClick={()=>setPage(p=>p+1)}>Следующая →</button>
   <button className="tool-btn" onClick={()=>setShowGrid(v=>!v)}>{showGrid?"Скрыть сетку":"Показать сетку"}</button>
   <button className="tool-btn" onClick={()=>setShowGuides(v=>!v)}>{showGuides?"Скрыть направляющие":"Поля и вылеты"}</button>
   {showGuides&&<><label className="tool-hint">Вылет, px <input className="tool-input" type="number" min="0" max="120" value={bleedInset} onChange={e=>setBleedInset(Math.max(0,Math.min(120,Number(e.target.value)||0)))}/></label><label className="tool-hint">Поле, px <input className="tool-input" type="number" min="0" max="160" value={marginInset} onChange={e=>setMarginInset(Math.max(0,Math.min(160,Number(e.target.value)||0)))}/></label></>}
   <button className="tool-btn" onClick={()=>void saveCurrentProject()}>Сохранить</button>
   <button className="tool-btn" onClick={()=>void saveProjectFile()}>Сохранить как…</button><button className="tool-btn" onClick={()=>void saveInterchangeToLibrary()}>Пакет UniOffice</button>
   <button className="tool-btn" onClick={()=>projectInput.current?.click()}>Открыть проект</button>
   <input ref={projectInput} hidden type="file" accept=".unilayout.json,.json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)openProjectFile(f);e.currentTarget.value=""}}/>
   <button className="tool-btn" onClick={exportCurrentPageSvg}>Экспорт SVG для UniVector</button>
   <button className="tool-btn" onClick={savePageSvgToLibrary}>В общую библиотеку</button>
   <button className="tool-btn" onClick={exportPdf}>Экспорт PDF</button>
   <span className="tool-hint">Страница {page} из {pageCount}</span>
  </div>
  <div className="layout-editor">
   <div className="layout-canvas-area">
    <div ref={pageRef} className={showGrid?"layout-page layout-page-grid":"layout-page"} style={pageDimensions()} onPointerMove={moveDrag} onPointerUp={()=>{setDragging(null);setResizing(null)}} onPointerCancel={()=>{setDragging(null);setResizing(null)}}>
     {showGuides&&<div className="layout-guides" aria-hidden="true" style={{"--layout-bleed":`${bleedInset}px`,"--layout-margin":`${marginInset}px`} as React.CSSProperties}><span className="layout-guide-bleed"/><span className="layout-guide-margin"/></div>}
     {blocks.filter(b=>b.page===page).map(b=><div key={b.id} className={selected===b.id?"layout-block selected":"layout-block"} style={{left:b.x,top:b.y,width:b.width,minHeight:b.height}} onPointerDown={e=>startDrag(e,b)}>
      {b.type==="text"?<textarea aria-label="Текстовый блок" value={b.text} onFocus={()=>setSelected(b.id)} onChange={e=>patch(b.id,{text:e.target.value})} style={{fontSize:b.fontSize,color:b.color,textAlign:b.align,minHeight:b.height,fontFamily:b.fontFamily||"Arial",fontWeight:b.fontWeight||"normal",fontStyle:b.fontStyle||"normal"}}/>:<img className="layout-image" src={b.src} alt={b.text} draggable={false} onClick={()=>setSelected(b.id)} style={{height:b.height,objectFit:b.imageFit||"contain"}}/>}
      <span className="drag-hint">Перетащите блок · {b.type==="text"?"текст":"изображение"}</span>
      {selected===b.id&&<button type="button" className="layout-resize-handle" aria-label="Изменить размер блока" title="Потяните, чтобы изменить размер" onPointerDown={e=>{e.preventDefault();e.stopPropagation();setSelected(b.id);setResizing({id:b.id,startX:e.clientX,startY:e.clientY,width:b.width,height:b.height,ratio:b.width/Math.max(1,b.height)});(e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId)}}/>}
     </div>)}
    </div>
   </div>
   <aside className="layout-inspector">
    <b>Макет и свойства</b>
    <p>Элементы страницы: {blocks.filter(b=>b.page===page).length}</p>
    <label>Колонки страницы<select className="tool-select" value={columns} onChange={e=>setColumns(Number(e.target.value))}><option value={1}>1 колонка</option><option value={2}>2 колонки</option><option value={3}>3 колонки</option></select></label>
    <button className="tool-btn" onClick={distributeColumns}>Распределить текст по колонкам</button>
    {active&&active.page===page?<div className="layout-properties">
     <b>Выбранный блок</b>
     <button className="tool-btn" onClick={duplicateSelectedBlock}>Дублировать блок</button>
     <button className="tool-btn" onClick={()=>changeStack("backward")}>На задний план</button><button className="tool-btn" onClick={()=>changeStack("forward")}>На передний план</button>
     {active.type==="text"?<>
      <label>Семейство шрифта<select className="tool-select" value={active.fontFamily||"Arial"} onChange={e=>patch(active.id,{fontFamily:e.target.value})}><option>Arial</option><option>Calibri</option><option>Georgia</option><option>Times New Roman</option><option>Verdana</option><option>Courier New</option><option>serif</option><option>sans-serif</option></select></label>
      <label>Размер шрифта<input type="number" min="8" max="96" value={active.fontSize} onChange={e=>patch(active.id,{fontSize:Math.max(8,Math.min(96,Number(e.target.value)||8))})}/></label>
      <label>Начертание<select className="tool-select" value={active.fontWeight||"normal"} onChange={e=>patch(active.id,{fontWeight:e.target.value as Block["fontWeight"]})}><option value="normal">Обычное</option><option value="bold">Полужирное</option></select></label>
      <label>Стиль<select className="tool-select" value={active.fontStyle||"normal"} onChange={e=>patch(active.id,{fontStyle:e.target.value as Block["fontStyle"]})}><option value="normal">Прямой</option><option value="italic">Курсив</option></select></label>
      <label>Цвет текста<input type="color" value={active.color} onChange={e=>patch(active.id,{color:e.target.value})}/></label>
      <label>Выравнивание<select className="tool-select" value={active.align} onChange={e=>patch(active.id,{align:e.target.value as Block["align"]})}><option value="left">Слева</option><option value="center">По центру</option><option value="right">Справа</option></select></label>
     </>:<><p>Изображение: {active.text}</p><label>Вписывание изображения<select className="tool-select" value={active.imageFit||"contain"} onChange={e=>patch(active.id,{imageFit:e.target.value as Block["imageFit"]})}><option value="contain">Вписать целиком</option><option value="cover">Заполнить рамку</option><option value="fill">Растянуть по рамке</option></select></label></>}
     <label>Позиция X<input type="number" min="0" max={Math.max(0,pageDimensions().width-active.width)} value={Math.round(active.x)} onChange={e=>patch(active.id,{x:Math.max(0,Math.min(pageDimensions().width-active.width,Number(e.target.value)||0))})}/></label>
     <label>Позиция Y<input type="number" min="0" max={Math.max(0,pageDimensions().height-active.height)} value={Math.round(active.y)} onChange={e=>patch(active.id,{y:Math.max(0,Math.min(pageDimensions().height-active.height,Number(e.target.value)||0))})}/></label>
     <label className="layout-ratio-lock"><input type="checkbox" checked={lockRatio} onChange={e=>setLockRatio(e.target.checked)}/> Сохранять пропорции при изменении размера</label>
     <label>Ширина (px)<input type="number" min="40" max="540" value={active.width} onChange={e=>patch(active.id,{width:Math.max(40,Math.min(540,Number(e.target.value)||40))})}/></label>
     <label>Высота (px)<input type="number" min="20" max="800" value={active.height} onChange={e=>patch(active.id,{height:Math.max(20,Math.min(800,Number(e.target.value)||20))})}/></label>
     <button className="tool-btn danger" onClick={()=>{setBlocks(b=>b.filter(x=>x.id!==active.id));setSelected(0)}}>Удалить блок</button>
    </div>:<p>Выберите блок на странице, чтобы изменить его свойства.</p>}
    <p className="layout-help">Перемещайте блоки перетаскиванием. PDF создаётся через системную печать браузера.</p>
   </aside>
  </div>
  <div className="layout-print-pages" aria-hidden="true">
   {Array.from({length:pageCount},(_,i)=>i+1).map(n=><div className="layout-print-page" key={n}>{blocks.filter(b=>b.page===n).map(b=><div key={b.id} className="layout-print-block" style={{left:b.x,top:b.y,width:b.width,fontSize:b.fontSize,color:b.color,textAlign:b.align}}>{b.type==="text"?b.text:<img src={b.src} alt={b.text}/>}</div>)}</div>)}
  </div>
 </div>;
}
