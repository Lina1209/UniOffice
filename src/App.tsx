import { useEffect, useRef, useState } from "react";
import { BookOpen, FileText, FileImage, PenTool, ScanText, Download, Plus, Printer, Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, Save, Menu, FolderOpen } from "lucide-react";
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Footer, PageNumber, Table, TableRow, TableCell, WidthType, BorderStyle } from "docx";
import mammoth from "mammoth/mammoth.browser";
import PdfTool from "./PdfTool";
import VectorTool from "./VectorTool";
import PhotoTool from "./PhotoTool";
import LayoutTool from "./LayoutTool";
import { loadLocalProject, saveLocalProject } from "./projectStorage";
import { saveFileAs } from "./fileActions";
import AIAssistant from "./AIAssistant";

type ModuleId = "writer" | "layout" | "pdf" | "vector" | "photo";
const modules: { id: ModuleId; name: string; subtitle: string; icon: typeof FileText }[] = [
 {id:"writer",name:"UniWriter",subtitle:"Документы",icon:FileText},
 {id:"layout",name:"UniLayout",subtitle:"Книги и макеты",icon:BookOpen},
 {id:"pdf",name:"UniPDF",subtitle:"PDF-документы",icon:ScanText},
 {id:"vector",name:"UniVector",subtitle:"Векторная графика",icon:PenTool},
 {id:"photo",name:"UniPhoto",subtitle:"Изображения",icon:FileImage}
];
const starter="<h1>Новый документ</h1><p>Начните создавать. Изменения сохраняются в этом браузере.</p>";

function inlineRuns(node:Node):TextRun[]{
 const runs:TextRun[]=[];
 const walk=(current:Node,style:{bold?:boolean;italics?:boolean;underline?:boolean;color?:string;size?:number;font?:string}={})=>{
  if(current.nodeType===Node.TEXT_NODE){const text=current.textContent||"";if(text)runs.push(new TextRun({text,bold:style.bold,italics:style.italics,underline:style.underline?{}:undefined,color:style.color,size:style.size,font:style.font}));return}
  if(!(current instanceof HTMLElement))return;
  const next={...style};
  const tag=current.tagName.toLowerCase();
  if(["b","strong"].includes(tag))next.bold=true;
  if(["i","em"].includes(tag))next.italics=true;
  if(tag==="u")next.underline=true;
  const css=current.style;
  if(css.fontWeight==="bold"||Number(css.fontWeight)>=600)next.bold=true;
  if(css.fontStyle==="italic")next.italics=true;
  if(css.textDecoration.includes("underline"))next.underline=true;
  if(/^#[0-9a-f]{6}$/i.test(css.color))next.color=css.color.slice(1).toUpperCase();
  if(css.fontSize){const px=parseFloat(css.fontSize);if(Number.isFinite(px))next.size=Math.max(8,Math.min(96,Math.round(px*.75)));}
  if(css.fontFamily)next.font=css.fontFamily.split(",")[0].replace(/["']/g,"").trim();
  current.childNodes.forEach(child=>walk(child,next));
 };
 node.childNodes.forEach(child=>walk(child));
 return runs.length?runs:[new TextRun("")];
}
export default function App(){
 const [active,setActive]=useState<ModuleId>("writer"),[content,setContent]=useState(()=>localStorage.getItem("unioffice-document")||starter),[title,setTitle]=useState("Без названия"),[saved,setSaved]=useState(true),[sidebar,setSidebar]=useState(true),[notice,setNotice]=useState(""),[pageMargin,setPageMargin]=useState(()=>Number(localStorage.getItem("unioffice-page-margin"))||20),[pageSize,setPageSize]=useState<"A4"|"A5"|"Letter">("A4"),[pageOrientation,setPageOrientation]=useState<"portrait"|"landscape">("portrait"),[writerStorageReady,setWriterStorageReady]=useState(false),[writerSaveStatus,setWriterSaveStatus]=useState("Локальное сохранение");
 const editor=useRef<HTMLDivElement>(null),docxInput=useRef<HTMLInputElement>(null),imageInput=useRef<HTMLInputElement>(null),nativeInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{localStorage.setItem("unioffice-document",content)},[content]);
 useEffect(()=>{let cancelled=false;(async()=>{try{const project=await loadLocalProject<any>("uniwriter:current");if(cancelled)return;if(project?.format==="uniwriter-project-v1"&&typeof project.content==="string"){setContent(project.content);setTitle(typeof project.title==="string"?project.title:"Без названия");if(Number.isFinite(project.pageMargin))setPageMargin(Math.max(10,Math.min(40,project.pageMargin)));if(["A4","A5","Letter"].includes(project.pageSize))setPageSize(project.pageSize);if(project.pageOrientation==="landscape"||project.pageOrientation==="portrait")setPageOrientation(project.pageOrientation);setWriterSaveStatus("Последний документ восстановлен");}}catch{setWriterSaveStatus("Восстановление недоступно")}finally{if(!cancelled)setWriterStorageReady(true)}})();return()=>{cancelled=true}},[]);
 useEffect(()=>{if(!writerStorageReady)return;setWriterSaveStatus("Сохранение…");const timer=window.setTimeout(()=>{saveLocalProject("uniwriter:current",{format:"uniwriter-project-v1",content,title,pageMargin,pageSize,pageOrientation,updatedAt:new Date().toISOString()}).then(()=>{setWriterSaveStatus("Автосохранено");setSaved(true)}).catch(()=>{setWriterSaveStatus("Ошибка автосохранения");setSaved(false)})},500);return()=>window.clearTimeout(timer)},[writerStorageReady,content,title,pageMargin,pageSize,pageOrientation]);
 useEffect(()=>{localStorage.setItem("unioffice-page-margin",String(pageMargin))},[pageMargin]);
 function command(cmd:string,value?:string){editor.current?.focus();document.execCommand(cmd,false,value);setContent(editor.current?.innerHTML||"");setSaved(false)}
 async function exportFile(kind:"html"|"txt"){const body=kind==="html"?`<!doctype html><html lang="ru"><meta charset="utf-8"><title>${title}</title><body>${content}</body></html>`:editor.current?.innerText||"";await saveFileAs(new Blob([body],{type:kind==="html"?"text/html;charset=utf-8":"text/plain;charset=utf-8"}),`${title||"document"}.${kind}`)}
 async function importDocx(file:File){try{const result=await mammoth.convertToHtml({arrayBuffer:await file.arrayBuffer()});setContent(result.value||starter);setTitle(file.name.replace(/\.docx$/i,""));setNotice(result.messages.length?"Документ открыт; часть сложного оформления могла быть упрощена.":"DOCX успешно открыт.");}catch{setNotice("Не удалось открыть DOCX. Проверьте, что файл не повреждён.")}}
 async function exportDocx(){
  const root=document.createElement("div");
  root.innerHTML=editor.current?.innerHTML||content;
  const blocks:Array<Paragraph|Table>=[];
  const addBlock=(el:Element)=>{
   const tag=el.tagName.toLowerCase();
   if(tag==="table"){
    const rows=Array.from(el.querySelectorAll(":scope > tbody > tr, :scope > thead > tr, :scope > tr"));
    const tableRows=rows.map((row,rowIndex)=>new TableRow({children:Array.from(row.children).filter(cell=>["td","th"].includes(cell.tagName.toLowerCase())).map(cell=>{
     const header=cell.tagName.toLowerCase()==="th"||rowIndex===0;
     const background=(cell as HTMLElement).style.backgroundColor;
     const fill=background&&background.startsWith("#")?background.slice(1).toUpperCase():header?"E8EEF8":undefined;
     return new TableCell({children:[new Paragraph({children:inlineRuns(cell)})],shading:fill?{fill}:undefined});
    })}));
    if(tableRows.length)blocks.push(new Table({rows:tableRows,width:{size:100,type:WidthType.PERCENTAGE},borders:{
     top:{style:BorderStyle.SINGLE,size:1,color:"AAB2C0"},bottom:{style:BorderStyle.SINGLE,size:1,color:"AAB2C0"},
     left:{style:BorderStyle.SINGLE,size:1,color:"AAB2C0"},right:{style:BorderStyle.SINGLE,size:1,color:"AAB2C0"},
     insideHorizontal:{style:BorderStyle.SINGLE,size:1,color:"AAB2C0"},insideVertical:{style:BorderStyle.SINGLE,size:1,color:"AAB2C0"}
    }}));
    return;
   }
   if(["h1","h2","h3","p","blockquote","li"].includes(tag)){
    const heading=tag==="h1"?HeadingLevel.HEADING_1:tag==="h2"?HeadingLevel.HEADING_2:tag==="h3"?HeadingLevel.HEADING_3:undefined;
    const alignment=(el as HTMLElement).style.textAlign==="center"?AlignmentType.CENTER:(el as HTMLElement).style.textAlign==="right"?AlignmentType.RIGHT:AlignmentType.LEFT;
    blocks.push(new Paragraph({heading,alignment,bullet:tag==="li"?{level:0}:undefined,children:inlineRuns(el)}));
    return;
   }
   Array.from(el.children).forEach(addBlock);
  };
  Array.from(root.children).forEach(addBlock);
  if(!blocks.length)blocks.push(new Paragraph({children:[new TextRun(root.textContent||"")]}));
  const marginTwips=Math.round(pageMargin*56.7);
  const footer=new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,children:[new TextRun({children:["Страница ",PageNumber.CURRENT," из ",PageNumber.TOTAL_PAGES]})]})]});
  const doc=new Document({sections:[{properties:{page:{size:{width:pageSize==="A5"?8391:pageSize==="Letter"?12240:11906,height:pageSize==="A5"?11906:pageSize==="Letter"?15840:16838,orientation:pageOrientation},margin:{top:marginTwips,right:marginTwips,bottom:marginTwips,left:marginTwips}}},footers:{default:footer},children:blocks}]});
  await saveFileAs(await Packer.toBlob(doc),`${title||"document"}.docx`);
  setNotice("DOCX сформирован: текст и таблицы включены. Проверьте сложное оформление в текстовом редакторе.");
 }

 function insertOrUpdateToc(){const root=editor.current;if(!root)return;const headings=Array.from(root.querySelectorAll("h1,h2,h3"));if(!headings.length){setNotice("Добавьте заголовки 1–3 уровня, затем обновите оглавление.");return}headings.forEach((h,i)=>{if(!h.id)h.id="toc-heading-"+(i+1)});const items=headings.map(h=>{const level=Number(h.tagName.slice(1));const label=(h.textContent||"Без названия").replace(/</g,"&lt;").replace(/>/g,"&gt;");return '<li style="margin-left:'+(level-1)*18+'px"><a href="#'+h.id+'">'+label+'</a></li>'}).join("");const existing=root.querySelector("[data-unioffice-toc]");const html='<nav data-unioffice-toc="true"><h2>Оглавление</h2><ol>'+items+'</ol></nav>';if(existing)existing.outerHTML=html;else root.insertAdjacentHTML("afterbegin",html);setContent(root.innerHTML);setNotice("Оглавление обновлено по заголовкам документа. Обновляйте его после изменения заголовков.") }
 function insertTable(){const rows=Math.max(1,Math.min(20,Number(prompt("Количество строк (1–20)","3"))||3));const cols=Math.max(1,Math.min(12,Number(prompt("Количество столбцов (1–12)","3"))||3));let html="<table style=\"border-collapse:collapse;width:100%;margin:12px 0\"><tbody>";for(let r=0;r<rows;r++){html+="<tr>";for(let c=0;c<cols;c++){const value=r===0?"Заголовок":"Ячейка "+(r+1)+"."+(c+1);html+="<td style=\"border:1px solid #8b93a5;padding:7px\">"+value+"</td>"}html+="</tr>"}html+="</tbody></table><p><br></p>";command("insertHTML",html)}
 function syncEditor(){if(editor.current){setContent(editor.current.innerHTML);setSaved(false)}}
 function selectedTableCell():HTMLTableCellElement|null{const selection=window.getSelection();const node=selection?.anchorNode;const element=node instanceof Element?node:node?.parentElement;const cell=element?.closest("td,th");return cell instanceof HTMLTableCellElement?cell:null}
 function tableAction(action:string){
  const cell=selectedTableCell();if(!cell){setNotice("Поставьте курсор внутрь ячейки таблицы и повторите действие.");return}
  const row=cell.parentElement as HTMLTableRowElement;const table=row.closest("table");if(!table)return;const cellIndex=cell.cellIndex;const rowIndex=row.rowIndex;
  if(action==="row-delete"){if(table.rows.length<=1){setNotice("В таблице должна остаться хотя бы одна строка.");return}row.remove()}
  if(action==="table-delete"){if(!confirm("Удалить всю таблицу?"))return;table.remove()}
  if(action==="row-after"||action==="row-before"){const newRow=table.insertRow(action==="row-after"?rowIndex+1:rowIndex);for(let i=0;i<row.cells.length;i++){const td=newRow.insertCell();td.innerHTML="Новая ячейка";td.style.cssText="border:1px solid #8b93a5;padding:7px"}}
  if(action==="column-delete"){if(row.cells.length<=1){setNotice("В таблице должен остаться хотя бы один столбец.");return}Array.from(table.rows).forEach(r=>r.cells[cellIndex]?.remove())}
  if(action==="column-after"||action==="column-before"){Array.from(table.rows).forEach(r=>{const td=r.insertCell(action==="column-after"?cellIndex+1:cellIndex);td.innerHTML="Новая ячейка";td.style.cssText="border:1px solid #8b93a5;padding:7px"})}
  if(action==="header"){Array.from(row.cells).forEach(td=>{const th=document.createElement("th");th.innerHTML=td.innerHTML;th.style.cssText=td.style.cssText+";background:#e8eef8;font-weight:700";td.replaceWith(th)})}
  if(action==="cell-color"){const color=prompt("Цвет заливки ячейки (например, #fff2cc)","#fff2cc");if(color&&/^#[0-9a-fA-F]{6}$/.test(color))cell.style.backgroundColor=color;else if(color)setNotice("Укажите цвет в формате #RRGGBB.")}
  syncEditor();
 }
 function insertPageElement(kind:"header"|"footer"){const label=kind==="header"?"Верхний колонтитул":"Нижний колонтитул";command("insertHTML","<p class=\"writer-"+kind+"\" style=\"border-bottom:1px solid #d7dce6;padding:6px 0;color:#667085;font-size:11px;text-align:center\">"+label+" — замените этот текст</p>")}
 function insertImage(file:File){const reader=new FileReader();reader.onload=()=>{editor.current?.focus();document.execCommand("insertImage",false,String(reader.result));setContent(editor.current?.innerHTML||"")};reader.readAsDataURL(file)}
 async function saveCurrentProject(){try{await saveLocalProject("uniwriter:current",{format:"uniwriter-project-v1",content:editor.current?.innerHTML||content,title,pageMargin,pageSize,pageOrientation,updatedAt:new Date().toISOString()});setWriterSaveStatus("Сохранено");setNotice("Документ сохранён.");}catch{setNotice("Не удалось сохранить документ.");}}
 async function saveNativeProject(){const project={format:"uniwriter-project-v1",content:editor.current?.innerHTML||content,title,pageMargin,pageSize,pageOrientation,updatedAt:new Date().toISOString()};await saveFileAs(new Blob([JSON.stringify(project,null,2)],{type:"application/json"}),`${title||"document"}.uniwriter.json`);setNotice("Редактируемый проект UniWriter сохранён.");}
 async function openNativeProject(file:File){if(file.size>30*1024*1024){setNotice("Файл проекта превышает 30 МБ.");return}try{const p=JSON.parse(await file.text());if(p?.format!=="uniwriter-project-v1"||typeof p.content!=="string"||p.content.length>20_000_000)throw new Error("Неверный формат проекта UniWriter.");setContent(p.content);setTitle(typeof p.title==="string"?p.title:"Без названия");if(Number.isFinite(p.pageMargin))setPageMargin(Math.max(10,Math.min(40,p.pageMargin)));if(["A4","A5","Letter"].includes(p.pageSize))setPageSize(p.pageSize);if(p.pageOrientation==="landscape"||p.pageOrientation==="portrait")setPageOrientation(p.pageOrientation);setNotice("Проект UniWriter открыт.")}catch(e){setNotice(e instanceof Error?e.message:"Не удалось открыть проект.")}}
 function newDocument(){if(confirm("Создать новый документ?")){setContent(starter);setTitle("Без названия");setNotice("")}}
 const current=modules.find(m=>m.id===active)!;
 return <div className="app-shell"><header className="topbar"><button className="icon-button" onClick={()=>setSidebar(!sidebar)} aria-label="Меню"><Menu size={19}/></button><div className="brand"><span className="brand-mark">U</span><span>UniOffice</span></div><span className="top-divider"/><input className="doc-title" value={title} onChange={e=>setTitle(e.target.value)} aria-label="Название документа"/><span className={saved?"save-state":"save-state unsaved"}><Save size={14}/>{writerSaveStatus}</span>{active==="writer"&&<button className="top-action" onClick={()=>exportFile("html")}><Download size={16}/> HTML</button>}</header>
 <div className="workspace">{sidebar&&<aside className="sidebar"><div className="side-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>{modules.map(m=><button key={m.id} className={active===m.id?"module active":"module"} onClick={()=>setActive(m.id)}><m.icon size={18}/><span><b>{m.name}</b><small>{m.subtitle}</small></span></button>)}<div className="side-bottom"><span>Файлы редакторов обрабатываются локально в браузере.</span></div></aside>}
 <main className="main-area"><div className="page-heading"><div><div className="eyebrow">ЕДИНАЯ ТВОРЧЕСКАЯ СРЕДА</div><h1>{current.name}</h1><p>{current.subtitle}</p></div>{active==="writer"&&<div className="writer-actions"><button className="primary-button" onClick={newDocument}><Plus size={17}/> Новый документ</button><input ref={docxInput} hidden type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.html,.htm,.txt,text/html,text/plain" onChange={e=>{const f=e.target.files?.[0];if(f){if(/\.docx$/i.test(f.name))void importDocx(f);else void importTextFile(f);}e.currentTarget.value=""}}/><button className="primary-button secondary" onClick={()=>docxInput.current?.click()}><FolderOpen size={16}/> Импорт DOCX / HTML / TXT</button><button className="primary-button secondary" onClick={()=>void exportDocx()}><Download size={16}/> Экспорт DOCX</button><button className="primary-button secondary" onClick={()=>exportFile("html")}>Экспорт HTML</button><button className="primary-button secondary" onClick={()=>exportFile("txt")}>Экспорт TXT</button><button className="primary-button secondary" onClick={()=>void saveCurrentProject()}>Сохранить</button><button className="primary-button secondary" onClick={()=>void saveNativeProject()}>Сохранить как…</button><input ref={nativeInput} hidden type="file" accept=".uniwriter.json,.json,application/json" onChange={e=>{const file=e.target.files?.[0];if(file)void openNativeProject(file);e.currentTarget.value=""}}/><button className="primary-button secondary" onClick={()=>nativeInput.current?.click()}>Открыть проект</button></div>}</div>
 {notice&&<div className="writer-notice" role="status">{notice}<button onClick={()=>setNotice("")}>×</button></div>}
 {active==="writer"?<section className="editor-card"><div className="toolbar"><button title="Жирный" onClick={()=>command("bold")}><Bold size={17}/></button><button title="Курсив" onClick={()=>command("italic")}><Italic size={17}/></button><button title="Подчёркивание" onClick={()=>command("underline")}><Underline size={17}/></button><span className="tool-separator"/><button title="Слева" onClick={()=>command("justifyLeft")}><AlignLeft size={17}/></button><button title="По центру" onClick={()=>command("justifyCenter")}><AlignCenter size={17}/></button><button title="Справа" onClick={()=>command("justifyRight")}><AlignRight size={17}/></button><span className="tool-separator"/><select aria-label="Стиль текста" onChange={e=>command("formatBlock",e.target.value)}><option value="p">Обычный текст</option><option value="h1">Заголовок 1</option><option value="h2">Заголовок 2</option><option value="h3">Заголовок 3</option><option value="blockquote">Цитата</option></select><select aria-label="Шрифт" title="Семейство шрифта" onChange={e=>command("fontName",e.target.value)}><option value="Arial">Arial</option><option value="Calibri">Calibri</option><option value="Times New Roman">Times New Roman</option><option value="Georgia">Georgia</option><option value="Verdana">Verdana</option><option value="Courier New">Courier New</option></select><select aria-label="Размер шрифта" title="Размер текста" onChange={e=>command("fontSize",e.target.value)}><option value="3">12 pt</option><option value="2">10 pt</option><option value="4">14 pt</option><option value="5">18 pt</option><option value="6">24 pt</option><option value="7">36 pt</option></select><button title="Маркированный список" onClick={()=>command("insertUnorderedList")}>• Список</button><button title="Нумерованный список" onClick={()=>command("insertOrderedList")}>1. Список</button><button title="Увеличить отступ" onClick={()=>command("indent")}>Отступ +</button><button title="Уменьшить отступ" onClick={()=>command("outdent")}>Отступ −</button><button title="Выделить цветом" onClick={()=>command("hiliteColor","#fff2a8")}>Маркер</button><button title="Очистить форматирование" onClick={()=>command("removeFormat")}>Очистить стиль</button><div className="toolbar-spacer"/><label className="writer-margin-label">Формат <select aria-label="Формат страницы" value={pageSize} onChange={e=>setPageSize(e.target.value as "A4"|"A5"|"Letter")}><option value="A4">A4</option><option value="A5">A5</option><option value="Letter">Letter</option></select></label><label className="writer-margin-label">Ориентация <select aria-label="Ориентация страницы" value={pageOrientation} onChange={e=>setPageOrientation(e.target.value as "portrait"|"landscape")}><option value="portrait">Книжная</option><option value="landscape">Альбомная</option></select></label><label className="writer-margin-label">Поля <select aria-label="Поля страницы" value={pageMargin} onChange={e=>setPageMargin(Number(e.target.value))}><option value={15}>Узкие · 15 мм</option><option value={20}>Обычные · 20 мм</option><option value={25}>Широкие · 25 мм</option><option value={30}>Очень широкие · 30 мм</option></select></label><button title="Создать или обновить оглавление" onClick={insertOrUpdateToc}>Оглавление</button><button title="Вставить таблицу: задайте строки и столбцы" onClick={insertTable}>Таблица</button><span className="tool-separator"/><button title="Строка выше выбранной" onClick={()=>tableAction("row-before")}>↑Строка</button><button title="Строка ниже выбранной" onClick={()=>tableAction("row-after")}>↓Строка</button><button title="Удалить строку" onClick={()=>tableAction("row-delete")}>−Строка</button><button title="Столбец слева" onClick={()=>tableAction("column-before")}>←Столбец</button><button title="Столбец справа" onClick={()=>tableAction("column-after")}>→Столбец</button><button title="Удалить столбец" onClick={()=>tableAction("column-delete")}>−Столбец</button><button title="Удалить таблицу целиком" onClick={()=>tableAction("table-delete")}>Удалить таблицу</button><button title="Сделать строку заголовком" onClick={()=>tableAction("header")}>Заголовок</button><button title="Заливка выбранной ячейки" onClick={()=>tableAction("cell-color")}>Заливка</button><button title="Вставить верхний колонтитул" onClick={()=>insertPageElement("header")}>Верхний колонтитул</button><button title="Вставить нижний колонтитул" onClick={()=>insertPageElement("footer")}>Нижний колонтитул</button><label className="writer-color-label">Цвет <input type="color" defaultValue="#263044" onChange={e=>command("foreColor",e.target.value)}/></label><input ref={imageInput} hidden type="file" accept="image/*" onChange={e=>e.target.files?.[0]&&insertImage(e.target.files[0])}/><button title="Вставить изображение" onClick={()=>imageInput.current?.click()}>Изображение</button><button title="Печать" onClick={()=>window.print()}><Printer size={17}/></button><button onClick={()=>exportFile("txt")}>TXT</button></div><div ref={editor} className="document-page" style={{padding:pageMargin+"mm",width:(pageOrientation==="landscape"?(pageSize==="A5"?210:pageSize==="Letter"?279.4:297):(pageSize==="A5"?148:pageSize==="Letter"?215.9:210))+"mm",minHeight:(pageOrientation==="landscape"?(pageSize==="A5"?148:pageSize==="Letter"?215.9:210):(pageSize==="A5"?210:pageSize==="Letter"?279.4:297))+"mm",boxSizing:"border-box"}} contentEditable suppressContentEditableWarning onInput={e=>{setContent(e.currentTarget.innerHTML);setSaved(false)}} dangerouslySetInnerHTML={{__html:content}}/><AIAssistant module="writer" context={"Документ: "+title+"\nТекст:\n"+(new DOMParser().parseFromString(content,"text/html").body.textContent||"").slice(0,14000)} onApply={action=>{if(action.type==="replace_document_text"&&typeof action.text==="string"){const html=action.text.split(/\r?\n/).map(line=>"<p>"+line.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+"</p>").join("");setContent(html);setSaved(false);setNotice("Текст от AI применён. Проверьте результат и сохраните документ.");}}}/></section>:active==="pdf"?<PdfTool/>:active==="vector"?<VectorTool/>:active==="photo"?<PhotoTool/>:<LayoutTool/>}
 <footer className="footer-note">UniOffice · Бесплатная среда для работы и творчества <span>На этом этапе обработка выполняется в вашем браузере.</span></footer></main></div></div>
  async function importTextFile(file:File){try{const raw=await file.text();if(/\.html?$/i.test(file.name)){const parsed=new DOMParser().parseFromString(raw,"text/html");setContent(parsed.body.innerHTML||raw);}else{setContent(raw.split(/\r?\n/).map(line=>"<p>"+line.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+"</p>").join(""));}setTitle(file.name.replace(/\.(html?|txt)$/i,""));setNotice("Документ импортирован.");}catch{setNotice("Не удалось импортировать документ.");}}
}