import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileImage, FileText, FolderOpen, Plus, Search, Trash2 } from "lucide-react";
import { loadLocalProject, updateLocalProject } from "./projectStorage";
import { getRecoveredAssetsForEditor, queueAssetForEditor, removeRecoveredAssetForEditor, type AssetEditorTarget, type RecoveredEditorAsset } from "./assetHandoff";
import { readInterchangePackage } from "./interchange";
import { getSharedAssetDataUrlByteSize, getSharedAssetMimeType, hasUnsafeSvgReference, getSharedAssetTotalSize, isValidSharedAssetRecord, MAX_SHARED_ASSET_ITEM_BYTES, MAX_SHARED_ASSET_TOTAL_BYTES } from "./sharedAssetValidation";
import { getUniqueSharedAssetName } from "./sharedAssetNames";

type Asset = { id:string; name:string; type:string; mime:string; data:string; size:number; addedAt:string };
const KEY = "unioffice:shared-assets:v1";
const allowed = (file:File) => /^(image\/(png|jpeg|jpg|webp|gif|svg\+xml)|application\/pdf|text\/plain|text\/html|application\/json)$/.test(file.type.split(";")[0].trim().toLowerCase()) || /\.(png|jpe?g|webp|gif|svg|pdf|txt|html?|unioffice\.json|uniwriter\.json|unipdf\.json|uniphoto\.json|univector\.json|unilayout\.json)$/i.test(file.name);

export default function SharedAssetLibrary() {
 const [assets,setAssets]=useState<Asset[]>([]);
 const [ready,setReady]=useState(false);
 const [query,setQuery]=useState("");
 const [message,setMessage]=useState("");
 const [recovered,setRecovered]=useState<{target:AssetEditorTarget;items:RecoveredEditorAsset[]}[]>([]);
 const input=useRef<HTMLInputElement>(null);
 useEffect(()=>{let live=true;(async()=>{try{const targets=["photo","vector","layout","writer","pdf"] as AssetEditorTarget[];const stored=await loadLocalProject<Asset[]>(KEY);if(live&&Array.isArray(stored))setAssets(stored.filter(isValidSharedAssetRecord));const recovery=await Promise.all(targets.map(target=>getRecoveredAssetsForEditor(target).catch(()=>[])));if(live)setRecovered(targets.map((target,index)=>({target,items:recovery[index]})).filter(entry=>entry.items.length>0));}catch{if(live)setMessage("Не удалось открыть локальную библиотеку.");}finally{if(live)setReady(true);}})();return()=>{live=false};},[]);
 const total=useMemo(()=>getSharedAssetTotalSize(assets),[assets]);
 const visible=useMemo(()=>assets.filter(a=>a.name.toLowerCase().includes(query.toLowerCase())),[assets,query]);
 async function importFiles(files:FileList|null){
  if(!files)return;
  for(const file of Array.from(files)){
   if(!allowed(file)){setMessage("Формат не поддерживается: "+file.name);continue;}
   if(file.size>MAX_SHARED_ASSET_ITEM_BYTES){setMessage("Файл больше 20 МБ: "+file.name);continue;}
   try{
    const data=await (file.type==="image/svg+xml" || /\.svg$/i.test(file.name)
     ? file.text().then(source=>{
        const xml=new DOMParser().parseFromString(source,"image/svg+xml");
        const root=xml.documentElement;
        if(xml.querySelector("parsererror")||root.localName!=="svg")throw new Error("Некорректный SVG");
        root.querySelectorAll("script,foreignObject,iframe,object,embed,audio,video").forEach(node=>node.remove());
        root.querySelectorAll("style").forEach(node=>{if(/@import/i.test(node.textContent||"")||hasUnsafeSvgReference(node.textContent||""))node.remove();});
        Array.from([root,...Array.from(root.querySelectorAll("*"))]).forEach(node=>{
         Array.from(node.attributes).forEach(attribute=>{
          const name=attribute.name.toLowerCase(),value=attribute.value.trim();
          if(name.startsWith("on"))node.removeAttribute(attribute.name);
          else if((name==="href"||name==="xlink:href")&&value&&!value.startsWith("#")&&!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(value))node.removeAttribute(attribute.name);
          else if(hasUnsafeSvgReference(value)) node.removeAttribute(attribute.name);
         });
        });
        return "data:image/svg+xml;base64,"+btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(root))));
       })
     : new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Ошибка чтения файла"));reader.readAsDataURL(file);}));
    const storedSize = getSharedAssetDataUrlByteSize(data);
    if (storedSize === null || storedSize <= 0 || storedSize > MAX_SHARED_ASSET_ITEM_BYTES) {
     setMessage("Не удалось проверить размер подготовленного файла: " + file.name);
     continue;
    }
    let savedName=file.name;
    const updated=await updateLocalProject<Asset[]>(KEY,current=>{
     const latest=Array.isArray(current)?current.filter(isValidSharedAssetRecord):[];
     const latestTotal=getSharedAssetTotalSize(latest);
     if(latestTotal+storedSize>MAX_SHARED_ASSET_TOTAL_BYTES)throw new Error("В общей библиотеке недостаточно места. Удалите ненужные материалы.");
     savedName=getUniqueSharedAssetName(file.name,latest.map(item=>item.name));
     const newAsset:Asset={id:typeof crypto.randomUUID==="function"?crypto.randomUUID():String(Date.now())+Math.random(),name:savedName,type:/\.(unioffice|uniwriter|unipdf|uniphoto|univector|unilayout)\.json$/i.test(file.name)?"Проект UniOffice":file.type.startsWith("image/")?"Изображение":file.type==="application/pdf"||/\.pdf$/i.test(file.name)?"PDF":"Текст",mime:getSharedAssetMimeType(file.name,file.type),data,size:storedSize,addedAt:new Date().toISOString()};
     return [...latest,newAsset];
    });
    setAssets(updated);
    setMessage("Добавлен материал: "+savedName);
   }catch(error){setMessage((error instanceof Error?error.message:"Не удалось обработать файл.")+" ("+file.name+")");}
  }
  if(input.current)input.current.value="";
 }
 async function rename(asset:Asset){const name=window.prompt("Новое название материала:",asset.name);if(!name?.trim())return;try{let savedName=name.trim().slice(0,180);const updated=await updateLocalProject<Asset[]>(KEY,current=>{const latest=Array.isArray(current)?current.filter(isValidSharedAssetRecord):[];savedName=getUniqueSharedAssetName(savedName,latest.filter(item=>item.id!==asset.id).map(item=>item.name));return latest.map(item=>item.id===asset.id?{...item,name:savedName}:item);});setAssets(updated);setMessage("Название материала обновлено: "+savedName);}catch{setMessage("Не удалось переименовать материал.");}}
 function download(asset:Asset){const a=document.createElement("a");a.href=asset.data;a.download=asset.name;a.click();}
 async function openInEditor(target:"photo"|"vector"|"layout",asset:Asset){try{await queueAssetForEditor(target,{target,name:asset.name,mime:asset.mime,data:asset.data});setMessage("Открываю «"+asset.name+"» в "+(target==="photo"?"UniPhoto":target==="vector"?"UniVector":"UniLayout")+"…");}catch(error){setMessage(error instanceof Error?error.message:"Не удалось передать файл редактору.");}}
 async function openInterchange(asset:Asset){try{const response=await fetch(asset.data);const file=new File([await response.blob()],asset.name,{type:"application/json"});const bundle=await readInterchangePackage(file);const extensions:Record<string,string>={writer:".uniwriter.json",pdf:".unipdf.json",photo:".uniphoto.json",vector:".univector.json",layout:".unilayout.json"};const nativeData="data:application/json;base64,"+btoa(unescape(encodeURIComponent(JSON.stringify(bundle.project))));await queueAssetForEditor(bundle.sourceModule,{target:bundle.sourceModule,name:(bundle.title||"project")+extensions[bundle.sourceModule],mime:"application/json",data:nativeData});setMessage("Открываю пакет «"+bundle.title+"» в "+bundle.sourceModule+"…");}catch(error){setMessage(error instanceof Error?error.message:"Не удалось открыть пакет UniOffice.");}}
 async function openInWriter(asset:Asset){try{await queueAssetForEditor("writer",{target:"writer",name:asset.name,mime:asset.mime,data:asset.data});setMessage("Открываю «"+asset.name+"» в UniWriter…");}catch(error){setMessage(error instanceof Error?error.message:"Не удалось передать файл UniWriter.");}}
 async function openInPdf(asset:Asset){try{await queueAssetForEditor("pdf",{target:"pdf",name:asset.name,mime:asset.mime,data:asset.data});setMessage("Открываю «"+asset.name+"» в UniPDF…");}catch(error){setMessage(error instanceof Error?error.message:"Не удалось передать файл UniPDF.");}}
 async function remove(asset:Asset){if(!window.confirm("Удалить материал «"+asset.name+"» из общей библиотеки?"))return;try{const updated=await updateLocalProject<Asset[]>(KEY,current=>(Array.isArray(current)?current:[]).filter(a=>a.id!==asset.id));setAssets(updated);setMessage("Материал удалён.");}catch{setMessage("Не удалось удалить материал.");}}
 return <section style={{padding:24,maxWidth:1100,margin:"0 auto"}}>
  <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16}}>
   <div style={{display:"flex",alignItems:"center",gap:10,marginRight:"auto"}}><FolderOpen size={26}/><div><h2 style={{margin:0}}>Общая библиотека материалов</h2><small>Материалы доступны в UniOffice на этом устройстве</small></div></div>
   <button className="primary-button" disabled={!ready} onClick={()=>input.current?.click()}><Plus size={16}/> Добавить файлы</button>
   <input ref={input} hidden type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,application/pdf,text/plain,text/html,application/json,.svg,.pdf,.txt,.html,.unioffice.json,.uniwriter.json,.unipdf.json,.uniphoto.json,.univector.json,.unilayout.json" onChange={e=>void importFiles(e.target.files)}/>
  </div>
  <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:16}}>
   <label style={{display:"flex",alignItems:"center",gap:8,flex:1,minWidth:220,border:"1px solid var(--border,#d8deea)",borderRadius:10,padding:"9px 12px"}}><Search size={17}/><input aria-label="Поиск материалов" placeholder="Поиск по названию…" value={query} onChange={e=>setQuery(e.target.value)} style={{border:0,outline:0,background:"transparent",width:"100%"}}/></label>
   <span>{assets.length} файлов · {(total/1024/1024).toFixed(1)} / 100 МБ</span>
  </div>
  {recovered.length>0&&<section aria-label="Восстановленные передачи" style={{marginBottom:18,padding:14,border:"1px solid var(--border,#d8deea)",borderRadius:12}}>
   <h3 style={{marginTop:0}}>Файлы, сохранённые для восстановления</h3>
   <p>Эти материалы не удалось открыть автоматически. Исходные данные сохранены отдельно — скачайте запись для проверки или удалите её.</p>
   {recovered.flatMap(entry=>entry.items.map(item=>({target:entry.target,item}))).map(({target,item})=><div key={target+"-"+item.recoveryId} style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",padding:"8px 0",borderTop:"1px solid var(--border,#d8deea)"}}>
    <span style={{flex:1,minWidth:160}}>{item.name||"Файл без названия"} · {target}</span>
    <button className="primary-button secondary" onClick={()=>{const blob=new Blob([JSON.stringify(item,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=(item.name||"handoff")+".recovery.json";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Скачать данные</button>
    <button className="primary-button secondary" onClick={()=>void (async()=>{try{await removeRecoveredAssetForEditor(target,item.recoveryId);setRecovered(current=>current.map(entry=>entry.target===target?{...entry,items:entry.items.filter(recoveredItem=>recoveredItem.recoveryId!==item.recoveryId)}:entry).filter(entry=>entry.items.length>0));setMessage("Запись восстановления удалена.");}catch{setMessage("Не удалось удалить запись восстановления. Попробуйте ещё раз.");}})()}>Удалить запись</button>
   </div>)}
  </section>}
  {message&&<p role="status" style={{fontSize:13,color:"var(--muted,#667085)"}}>{message}</p>}
  {!ready?<p>Открываю библиотеку…</p>:visible.length===0?<div style={{padding:36,textAlign:"center",border:"1px dashed var(--border,#d8deea)",borderRadius:14}}><FolderOpen size={32}/><p>{query?"Ничего не найдено.":"Библиотека пока пуста. Добавьте изображения, SVG, PDF или текстовые файлы."}</p></div>:
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:12}}>
    {visible.map(asset=><article key={asset.id} style={{border:"1px solid var(--border,#d8deea)",borderRadius:12,padding:12,minWidth:0}}>
     <div style={{height:110,display:"grid",placeItems:"center",background:"var(--surface,#f5f7fb)",borderRadius:8,overflow:"hidden",marginBottom:10}}>
      {asset.mime.startsWith("image/")?<img src={asset.data} alt="" style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain"}}/>:asset.mime==="application/pdf"||/\.pdf$/i.test(asset.name)?<FileText size={38}/>:<FileImage size={38}/>}
     </div>
     <strong title={asset.name} style={{display:"block",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{asset.name}</strong>
     <small>{asset.type} · {(asset.size/1024).toFixed(0)} КБ · {new Date(asset.addedAt).toLocaleString()}</small>
     <div style={{display:"flex",gap:6,marginTop:10,flexWrap:"wrap"}}>
      <button className="primary-button secondary" onClick={()=>download(asset)}><Download size={14}/> Скачать</button>
      {asset.mime.startsWith("image/")&&<button className="primary-button secondary" onClick={()=>void openInEditor("photo",asset)}>В UniPhoto</button>}
      {(/\.pdf$/i.test(asset.name)||asset.mime==="application/pdf")&&<button className="primary-button secondary" onClick={()=>void openInPdf(asset)}>В UniPDF</button>}
      {(asset.mime.startsWith("image/")||/\.(html?|txt)$/i.test(asset.name)||asset.mime==="text/html"||asset.mime==="text/plain")&&<button className="primary-button secondary" onClick={()=>void openInWriter(asset)}>В UniWriter</button>}
      {asset.name.toLowerCase().endsWith(".unioffice.json")&&<button className="primary-button secondary" onClick={()=>void openInterchange(asset)}>Открыть пакет</button>}
      {/\.uniwriter\.json$/i.test(asset.name)&&<button className="primary-button secondary" onClick={()=>openInWriter(asset)}>Открыть проект UniWriter</button>}
      {/\.unipdf\.json$/i.test(asset.name)&&<button className="primary-button secondary" onClick={()=>openInPdf(asset)}>Открыть проект UniPDF</button>}
      {/\.uniphoto\.json$/i.test(asset.name)&&<button className="primary-button secondary" onClick={()=>openInEditor("photo",asset)}>Открыть проект UniPhoto</button>}
      {/\.univector\.json$/i.test(asset.name)&&<button className="primary-button secondary" onClick={()=>openInEditor("vector",asset)}>Открыть проект UniVector</button>}
      {/\.unilayout\.json$/i.test(asset.name)&&<button className="primary-button secondary" onClick={()=>openInEditor("layout",asset)}>Открыть проект UniLayout</button>}
      {(/\.svg$/i.test(asset.name)||asset.mime==="image/svg+xml")&&<><button className="primary-button secondary" onClick={()=>openInEditor("vector",asset)}>В UniVector</button><button className="primary-button secondary" onClick={()=>openInEditor("layout",asset)}>В UniLayout</button></>}
      <button className="primary-button secondary" onClick={()=>rename(asset)}>Переименовать</button>
      <button className="primary-button secondary" aria-label={"Удалить "+asset.name} onClick={()=>remove(asset)}><Trash2 size={14}/></button>
     </div>
    </article>)}
   </div>}
  <p style={{fontSize:12,color:"var(--muted,#667085)",marginTop:18}}>Лимит: 20 МБ на файл и 100 МБ на библиотеку. Данные хранятся локально в браузере и не синхронизируются автоматически между устройствами.</p>
 </section>;
}
