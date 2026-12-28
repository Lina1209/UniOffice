import { updateLocalProject } from "./projectStorage";
import { getUniqueSharedAssetName } from "./sharedAssetNames";
import { getSharedAssetTotalSize, isValidSharedAssetRecord, MAX_SHARED_ASSET_ITEM_BYTES, MAX_SHARED_ASSET_TOTAL_BYTES } from "./sharedAssetValidation";

type SharedAsset = { id:string; name:string; type:string; mime:string; data:string; size:number; addedAt:string };
const KEY="unioffice:shared-assets:v1";

export async function saveBlobToSharedLibrary(blob:Blob,name:string):Promise<string>{
 if(blob.size>MAX_SHARED_ASSET_ITEM_BYTES)throw new Error("Файл превышает лимит библиотеки 20 МБ.");
 if(!blob.size)throw new Error("Нельзя сохранить пустой файл.");
 const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Не удалось прочитать подготовленный файл."));reader.onabort=()=>reject(new Error("Чтение подготовленного файла отменено."));reader.readAsDataURL(blob);});
 const mime=blob.type||"application/octet-stream";
 const type=mime.startsWith("image/")?"Изображение":mime==="application/pdf"?"PDF":"Текст";
 let savedName = name.slice(0,180);
 await updateLocalProject<SharedAsset[]>(KEY,current=>{
  if (current !== null && !Array.isArray(current)) {
   throw new Error("Общая библиотека повреждена. Сохранённые материалы не изменены.");
  }
  const assets = current ?? [];
  if (assets.some(asset => !isValidSharedAssetRecord(asset))) {
   throw new Error("В общей библиотеке обнаружена повреждённая запись. Сохранённые материалы не изменены.");
  }
  const total=getSharedAssetTotalSize(assets);
  if(total+blob.size>MAX_SHARED_ASSET_TOTAL_BYTES)throw new Error("В общей библиотеке недостаточно места. Лимит — 100 МБ.");
  savedName = getUniqueSharedAssetName(savedName, assets.map(item=>item.name));
  const asset:SharedAsset={id:typeof crypto.randomUUID==="function"?crypto.randomUUID():String(Date.now())+Math.random(),name:savedName,type,mime,data,size:blob.size,addedAt:new Date().toISOString()};
  return [...assets,asset];
 });
 return savedName;
}
