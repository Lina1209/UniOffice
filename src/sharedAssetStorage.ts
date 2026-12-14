import { loadLocalProject, saveLocalProject } from "./projectStorage";

type SharedAsset = { id:string; name:string; type:string; mime:string; data:string; size:number; addedAt:string };
const KEY="unioffice:shared-assets:v1";
const MAX_ITEM=20*1024*1024;
const MAX_TOTAL=100*1024*1024;

export async function saveBlobToSharedLibrary(blob:Blob,name:string):Promise<void>{
 if(blob.size>MAX_ITEM)throw new Error("Файл превышает лимит библиотеки 20 МБ.");
 if(!blob.size)throw new Error("Нельзя сохранить пустой файл.");
 const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Не удалось прочитать подготовленный файл."));reader.readAsDataURL(blob);});
 const assets=await loadLocalProject<SharedAsset[]>(KEY)||[];
 if(!Array.isArray(assets))throw new Error("Не удалось прочитать общую библиотеку.");
 const total=assets.reduce((sum,item)=>sum+(Number(item.size)||0),0);
 if(total+blob.size>MAX_TOTAL)throw new Error("В общей библиотеке недостаточно места. Лимит — 100 МБ.");
 const mime=blob.type||"application/octet-stream";
 const type=mime.startsWith("image/")?"Изображение":mime==="application/pdf"?"PDF":"Текст";
 const asset:SharedAsset={id:typeof crypto.randomUUID==="function"?crypto.randomUUID():String(Date.now())+Math.random(),name:name.slice(0,180),type,mime,data,size:blob.size,addedAt:new Date().toISOString()};
 await saveLocalProject(KEY,[...assets,asset]);
}
