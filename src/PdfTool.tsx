import { useEffect, useRef, useState, type MouseEvent } from "react";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import * as pdfjs from "pdfjs-dist";
import { loadLocalProject, saveLocalProject } from "./projectStorage";
import { saveFileAs } from "./fileActions";
import { consumeAssetForEditor } from "./assetHandoff";
import { saveBlobToSharedLibrary } from "./sharedAssetStorage";
import { saveInterchangePackageToLibrary } from "./interchange";
import { decodePdfProjectBase64, isPdfImportFileSizeAllowed, isPdfProjectFileSizeAllowed, isPdfSignatureValid, isValidPdfProjectNotes } from "./pdfProjectValidation";
import AIAssistant from "./AIAssistant";
import "./tools.css";

(pdfjs as any).GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

type PdfNote = { id: string; page: number; text: string; createdAt: string };

export default function PdfTool() {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState("document.pdf");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("Загрузите PDF-файл, чтобы просмотреть и обработать его.");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<number[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [annotationMode, setAnnotationMode] = useState<"none" | "text" | "highlight">("none");
  const [annotationText, setAnnotationText] = useState("Комментарий");
  const [pageRange, setPageRange] = useState("1");
  const [signatureReady, setSignatureReady] = useState(false);
  const [signatureMode, setSignatureMode] = useState(false);
  const [formMode, setFormMode] = useState<"none" | "text" | "checkbox" | "dropdown" | "optionlist" | "radio">("none");
  const [formFieldName, setFormFieldName] = useState("text_field");
  const [formFieldOptions, setFormFieldOptions] = useState("Вариант 1, Вариант 2, Вариант 3");
  const [existingFormFields, setExistingFormFields] = useState<Array<{name:string;kind:string;value:string|string[]|boolean;options:string[];multiselect:boolean;required:boolean;readOnly:boolean;maxLength:number|null;multiline:boolean}>>([]);
  const [formValues, setFormValues] = useState<Record<string,string|string[]|boolean>>({});
  const signatureCanvas = useRef<HTMLCanvasElement>(null);
  const signatureDrawing = useRef(false);
  const signatureLastPoint = useRef<{x:number;y:number}|null>(null);
  const [aiPageText, setAiPageText] = useState("");
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<PdfNote[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const projectInput = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const searchRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await loadLocalProject<any>("unipdf:current");
        if (cancelled) return;
        if (saved?.format === "unipdf-project-v1" && saved.bytes instanceof Uint8Array && saved.bytes.length >= 5 && saved.bytes.length <= 120 * 1024 * 1024 && new TextDecoder().decode(saved.bytes.slice(0, 5)) === "%PDF-" && isValidPdfProjectNotes(saved.notes) && Number.isInteger(saved.page) && saved.page > 0) {
          const doc = await (pdfjs as any).getDocument({ data: saved.bytes.slice() }).promise;
          if (cancelled) return;
          setBytes(saved.bytes); setFileName(typeof saved.fileName === "string" ? saved.fileName : "document.pdf");
          setPages(doc.numPages); setPage(Math.min(saved.page, doc.numPages));
          setNotes(saved.notes.filter((n: any) => n && typeof n.id === "string" && Number.isInteger(n.page) && n.page > 0 && n.page <= doc.numPages && typeof n.text === "string" && typeof n.createdAt === "string"));
          setNote("Восстановлен последний PDF-проект."); setSaveStatus("Проект восстановлен");
        }
      } catch { setSaveStatus("Автовосстановление недоступно"); }
      finally { if (!cancelled) setStorageReady(true); }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!storageReady || !bytes) return;
    setSaveStatus("Сохранение…");
    const timer = window.setTimeout(() => {
      saveLocalProject("unipdf:current", { format: "unipdf-project-v1", bytes, fileName, page, notes, updatedAt: new Date().toISOString() })
        .then(() => setSaveStatus("Автосохранено")).catch(() => setSaveStatus("Не удалось автосохранить проект"));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [storageReady, bytes, fileName, page, notes]);

  useEffect(() => {
    if (!storageReady) return;
    const consumePending = async () => {
      const file = await consumeAssetForEditor("pdf");
      if (file) {
        if (/\.unipdf\.json$/i.test(file.name)) void openProjectFile(file);
        else void load(file);
      }
    };
    void consumePending();
    const onNavigate = (event: Event) => {
      if ((event as CustomEvent<{ target?: string }>).detail?.target === "pdf") void consumePending();
    };
    window.addEventListener("unioffice:navigate-editor", onNavigate);
    return () => window.removeEventListener("unioffice:navigate-editor", onNavigate);
  }, [storageReady]);

  useEffect(() => {
    let active = true;
    if (!bytes) { setExistingFormFields([]); setFormValues({}); return; }
    (async () => {
      try {
        const doc = await PDFDocument.load(bytes);
        const fields = doc.getForm().getFields().map((field: any) => {
          const name = field.getName();
          const kind = field.constructor?.name || "PDFField";
          let value: string | string[] | boolean = "";
          let options: string[] = [];
          let multiselect = false;
          const required = typeof field.isRequired === "function" ? field.isRequired() : false;
          const supported = ["PDFTextField","PDFCheckBox","PDFDropdown","PDFOptionList","PDFRadioGroup"].includes(kind);
          const readOnly = (typeof field.isReadOnly === "function" ? field.isReadOnly() : false) || !supported;
          const maxLength = typeof field.getMaxLength === "function" ? field.getMaxLength() : null;
          const multiline = typeof field.isMultiline === "function" ? field.isMultiline() : false;
          if (kind === "PDFCheckBox") value = field.isChecked();
          else if (kind === "PDFTextField") value = field.getText() || "";
          else if (kind === "PDFDropdown" || kind === "PDFOptionList" || kind === "PDFRadioGroup") {
            options = typeof field.getOptions === "function" ? field.getOptions() : [];
            const selected = field.getSelected?.() || [];
            multiselect = typeof field.isMultiselect === "function" && field.isMultiselect();
            value = multiselect ? selected : (selected[0] || "");
          }
          return {name,kind,value,options,multiselect,required,readOnly,maxLength,multiline};
        });
        if (active) {
          setExistingFormFields(fields);
          setFormValues(Object.fromEntries(fields.map((field:any)=>[field.name,field.value])));
        }
      } catch { if (active) { setExistingFormFields([]); setFormValues({}); } }
    })();
    return () => { active = false; };
  }, [bytes]);

  async function saveFormValues() {
    if (!bytes || busy || !existingFormFields.length) return;
    setBusy(true);
    try {
      const doc = await PDFDocument.load(bytes);
      const form = doc.getForm();
      for (const item of existingFormFields) {
        const field: any = form.getField(item.name);
        const value = formValues[item.name];
        if (item.readOnly) continue;
        if (item.required && (value === "" || value === false || value == null || (Array.isArray(value) && value.length === 0))) throw new Error("Заполните обязательное поле: " + item.name);
        if (item.kind === "PDFTextField") {
          const text = String(value ?? "");
          if (item.maxLength && text.length > item.maxLength) throw new Error("Поле «" + item.name + "» допускает не более " + item.maxLength + " символов.");
          field.setText(text);
        }
        else if (item.kind === "PDFCheckBox") value ? field.check() : field.uncheck();
        else if (item.kind === "PDFDropdown" || item.kind === "PDFOptionList" || item.kind === "PDFRadioGroup") {
          if (Array.isArray(value) ? value.length > 0 : String(value ?? "") !== "") field.select(value as string | string[]);
          else if (item.kind !== "PDFRadioGroup") field.clear();
        }
      }
      form.updateFieldAppearances();
      const updated = await doc.save();
      setBytes(updated);
      const result = await save(updated, fileName.replace(/\\.pdf$/i, "") + "-filled.pdf");
      setNote(result === "cancelled" ? "Поля заполнены в UniPDF; экспорт файла отменён." : "Заполненные поля сохранены в PDF.");
    } catch { setNote("Не удалось сохранить форму. Проверьте обязательные поля и допустимые варианты."); }
    finally { setBusy(false); }
  }

  async function saveCurrentProject() { if(!bytes)return; try { await saveLocalProject("unipdf:current",{format:"unipdf-project-v1",bytes:bytes.slice(),fileName,page,notes,updatedAt:new Date().toISOString()});setSaveStatus("Сохранено"); } catch { setSaveStatus("Ошибка сохранения"); } }
  async function saveInterchangeToLibrary() { if(!bytes)return; try { let binary=""; for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); const savedName=await saveInterchangePackageToLibrary("pdf",fileName,{format:"unipdf-project-v1",fileName,page,notes,pdfBase64:btoa(binary)});setNote("Пакет сохранён: "+savedName+"."); } catch(error){setNote(error instanceof Error?error.message:"Не удалось сохранить пакет UniOffice.");} }
  async function saveProjectFile() {
    if (!bytes) return;
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const project = { format: "unipdf-project-v1", fileName, page, notes, pdfBase64: btoa(binary) };
    const blob = new Blob([JSON.stringify(project)], { type: "application/json" });
    try {
      const result = await saveFileAs(blob, fileName.replace(/\.pdf$/i, "") + ".unipdf.json");
      setNote(result === "cancelled" ? "Сохранение проекта UniPDF отменено." : "Проект UniPDF сохранён.");
    } catch { setNote("Не удалось сохранить проект UniPDF."); }
  }

  async function openProjectFile(file: File) {
    if (!isPdfProjectFileSizeAllowed(file.size)) {
      setNote("Размер проекта UniPDF некорректен или превышает допустимый лимит.");
      return;
    }
    try {
      const project = JSON.parse(await file.text());
      if (project?.format !== "unipdf-project-v1" || !isValidPdfProjectNotes(project.notes)) throw new Error("Неподдерживаемый формат проекта UniPDF.");
      const restored = decodePdfProjectBase64(project.pdfBase64);
      if (!restored) throw new Error("Повреждённые или слишком большие данные PDF.");
      const doc = await (pdfjs as any).getDocument({ data: restored.slice() }).promise;
      const validNotes = project.notes.filter((n: any) => n && typeof n.id === "string" && Number.isInteger(n.page) && n.page > 0 && n.page <= doc.numPages && typeof n.text === "string" && typeof n.createdAt === "string");
      setBytes(restored); setFileName(typeof project.fileName === "string" ? project.fileName : "document.pdf");
      setPages(doc.numPages); setPage(Math.max(1, Math.min(Number.isInteger(project.page) ? project.page : 1, doc.numPages)));
      setNotes(validNotes); setMatches([]); setQuery(""); setMatchIndex(0); setNote("Проект UniPDF открыт.");
    } catch (error) { setNote(error instanceof Error ? error.message : "Не удалось открыть проект."); }
  }


  async function createPdfFromImages(files: FileList | File[]) {
    const images = Array.from(files).filter(file => ["image/png", "image/jpeg"].includes(file.type));
    if (!images.length) { setNote("Выберите изображения PNG или JPEG."); return; }
    if (images.length > 100) { setNote("За один раз можно добавить не более 100 изображений."); return; }
    const totalImageBytes = images.reduce((total, file) => total + file.size, 0);
    if (images.some(file => !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > 20 * 1024 * 1024) ||
        totalImageBytes > 100 * 1024 * 1024) {
      setNote("Каждое изображение должно быть не больше 20 МБ, общий размер — не больше 100 МБ.");
      return;
    }
    setBusy(true);
    try {
      const doc = await PDFDocument.create();
      for (const file of images) {
        const data = new Uint8Array(await file.arrayBuffer());
        const image = file.type === "image/png" ? await doc.embedPng(data) : await doc.embedJpg(data);
        const pageWidth = 595.28, pageHeight = 841.89, margin = 28;
        const scale = Math.min((pageWidth - margin * 2) / image.width, (pageHeight - margin * 2) / image.height);
        const width = image.width * scale, height = image.height * scale;
        const pdfPage = doc.addPage([pageWidth, pageHeight]);
        pdfPage.drawImage(image, { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height });
      }
      const output = await doc.save();
      const name = images.length === 1 ? images[0].name.replace(/\.(png|jpe?g)$/i, "") + ".pdf" : "unioffice-images.pdf";
      setBytes(output); setFileName(name); setPages(images.length); setPage(1);
      setNotes([]); setMatches([]); setMatchIndex(0); setQuery("");
      const result = await save(output, name);
      setNote(result === "cancelled" ? "PDF создан и открыт в UniPDF; экспорт файла отменён." : "Создан PDF из " + images.length + " изображений. Каждое изображение размещено на отдельной странице.");
    } catch { setNote("Не удалось создать PDF. Проверьте формат и размер изображений."); }
    finally { setBusy(false); }
  }

  async function load(f: File) {
    if (!isPdfImportFileSizeAllowed(f.size)) {
      setNote("PDF превышает лимит 120 МБ. Выберите файл меньшего размера.");
      return;
    }
    setBusy(true);
    try {
      const header = new Uint8Array(await f.slice(0, 5).arrayBuffer());
      if (!isPdfSignatureValid(header)) {
        setNote("Выбранный файл не является корректным PDF.");
        return;
      }
      const b = new Uint8Array(await f.arrayBuffer());
      const doc = await (pdfjs as any).getDocument({ data: b.slice() }).promise;
      setBytes(b); setFileName(f.name); setPages(doc.numPages); setPage(1);
      setMatches([]); setMatchIndex(0); setQuery(""); setNotes([]);
      setNote("Открыт файл: " + f.name);
    } catch {
      setNote("Не удалось открыть PDF. Возможно, файл повреждён или защищён.");
    } finally { setBusy(false); }
  }

  useEffect(() => { let active=true; setAiPageText(""); (async()=>{if(!bytes)return;try{const doc=await (pdfjs as any).getDocument({data:bytes.slice()}).promise;const current=await doc.getPage(page);const text=await current.getTextContent();if(active)setAiPageText((text.items||[]).map((item:any)=>item.str||"").join(" ").slice(0,10000));}catch{if(active)setAiPageText("");}})();return()=>{active=false}; },[bytes,page]);

  useEffect(() => {
    let active = true;
    let loadingTask: any = null;
    let renderTask: any = null;
    (async () => {
      if (!bytes || !canvas.current) return;
      try {
        loadingTask = (pdfjs as any).getDocument({ data: bytes.slice() });
        const doc = await loadingTask.promise;
        if (!active) return;
        const p = await doc.getPage(page);
        if (!active) return;
        const viewport = p.getViewport({ scale: 1.25 });
        const c = canvas.current, ctx = c?.getContext("2d");
        if (!c || !ctx || !active) return;
        c.width = viewport.width; c.height = viewport.height;
        renderTask = p.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
        if (active) setNote(`Страница ${page} из ${pages}`);
      } catch {
        if (active) setNote("Ошибка отображения страницы.");
      }
    })();
    return () => {
      active = false;
      try { renderTask?.cancel(); } catch { /* render may already be complete */ }
      if (loadingTask) void loadingTask.destroy().catch(() => {});
    };
  }, [bytes, page, pages]);


  useEffect(() => {
    let active = true;
    let loadingTask: any = null;
    const renderTasks = new Set<any>();
    setThumbnails({});
    if (!bytes || !pages) return () => { active = false; };
    (async () => {
      try {
        loadingTask = (pdfjs as any).getDocument({ data: bytes.slice() });
        const doc = await loadingTask.promise;
        const count = Math.min(doc.numPages, 80);
        for (let index = 1; index <= count; index++) {
          if (!active) return;
          const pdfPage = await doc.getPage(index);
          if (!active) return;
          const viewport = pdfPage.getViewport({ scale: 0.22 });
          const thumb = document.createElement("canvas");
          thumb.width = Math.ceil(viewport.width);
          thumb.height = Math.ceil(viewport.height);
          const context = thumb.getContext("2d");
          if (!context) continue;
          const task = pdfPage.render({ canvasContext: context, viewport });
          renderTasks.add(task);
          try {
            await task.promise;
          } finally {
            renderTasks.delete(task);
          }
          if (active) setThumbnails(current => ({ ...current, [index]: thumb.toDataURL("image/jpeg", 0.72) }));
          thumb.width = 0;
          thumb.height = 0;
        }
      } catch {
        if (active) setNote("Миниатюры страниц не удалось построить.");
      }
    })();
    return () => {
      active = false;
      for (const task of renderTasks) {
        try { task.cancel(); } catch { /* render may already be complete */ }
      }
      if (loadingTask) void loadingTask.destroy().catch(() => {});
    };
  }, [bytes, pages]);

  async function saveCurrentPdfToLibrary() {
    if(!bytes)return;
    try{await saveBlobToSharedLibrary(new Blob([bytes.slice().buffer as ArrayBuffer],{type:"application/pdf"}),fileName||"document.pdf");setNote("PDF добавлен в общую библиотеку.");}
    catch(error){setNote(error instanceof Error?error.message:"Не удалось добавить PDF в библиотеку.");}
  }

  async function save(data: Uint8Array, name: string) {
    const blob = new Blob([data as BlobPart], { type: "application/pdf" });
    return saveFileAs(blob, name);
  }

  async function mutate(fn: (doc: PDFDocument) => Promise<void> | void, name: string) {
    if (!bytes) return;
    setBusy(true);
    try {
      const doc = await PDFDocument.load(bytes);
      await fn(doc);
      if (doc.getPageCount() < 1) throw new Error("В PDF должна остаться хотя бы одна страница.");
      const updated = await doc.save();
      setBytes(updated);
      setPages(doc.getPageCount());
      setPage(current => Math.min(current, doc.getPageCount()));
      setMatches([]); setMatchIndex(0);
      const result = await save(updated, name);
      setNote(result === "cancelled" ? "Изменения применены в UniPDF; экспорт файла отменён." : "Изменения применены к открытому документу и сохранены в PDF.");
    } catch { setNote("Не удалось обработать этот PDF. Возможно, файл имеет ограничения или повреждён."); }
    finally { setBusy(false); }
  }

  async function exportPageAsImage() {
    if (!bytes || busy) return;
    setBusy(true);
    try {
      const doc = await (pdfjs as any).getDocument({ data: bytes.slice() }).promise;
      const sourcePage = await doc.getPage(page);
      const viewport = sourcePage.getViewport({ scale: 2 });
      const output = document.createElement("canvas");
      output.width = Math.ceil(viewport.width);
      output.height = Math.ceil(viewport.height);
      const context = output.getContext("2d");
      if (!context) throw new Error("Canvas недоступен.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, output.width, output.height);
      await sourcePage.render({ canvasContext: context, viewport }).promise;
      const blob = await new Promise<Blob>((resolve, reject) => output.toBlob(value => value ? resolve(value) : reject(new Error("Не удалось сформировать PNG.")), "image/png"));
      const base = fileName.replace(/\\.pdf$/i, "") || "page";
      const result = await saveFileAs(blob, base + "-page-" + page + ".png");
      output.width = 0;
      output.height = 0;
      setNote(result === "cancelled" ? "Экспорт PNG отменён." : "Страница " + page + " экспортирована в PNG.");
    } catch {
      setNote("Не удалось экспортировать страницу в изображение.");
    } finally { setBusy(false); }
  }

  async function extractPage() {
    if (!bytes) return;
    setBusy(true);
    try {
      const source = await PDFDocument.load(bytes), out = await PDFDocument.create();
      const [p] = await out.copyPages(source, [page - 1]); out.addPage(p);
      const result = await save(await out.save(), "unioffice-page.pdf"); setNote(result === "cancelled" ? "Экспорт страницы отменён." : "Страница извлечена.");
    } catch { setNote("Не удалось извлечь страницу."); }
    finally { setBusy(false); }
  }

  async function extractSelectedPages() {
    if (!bytes || !pages) return;
    const raw = pageRange.trim();
    if (!raw) { setNote("Укажите страницы, например: 1, 3-5, 8."); return; }
    try {
      const selected = new Set<number>();
      for (const part of raw.split(",")) {
        const value = part.trim();
        const range = value.match(/^(\\d+)\\s*-\\s*(\\d+)$/);
        if (range) {
          const start = Number(range[1]), end = Number(range[2]);
          if (start < 1 || end < start || end > pages || end - start > 999) throw new Error("Диапазон страниц некорректен.");
          for (let n = start; n <= end; n++) selected.add(n);
        } else if (/^\\d+$/.test(value)) {
          const n = Number(value);
          if (n < 1 || n > pages) throw new Error("Номер страницы вне документа.");
          selected.add(n);
        } else throw new Error("Используйте номера и диапазоны через запятую.");
      }
      const indices = [...selected].sort((a,b)=>a-b).map(n=>n-1);
      if (!indices.length) throw new Error("Не выбраны страницы.");
      setBusy(true);
      const source = await PDFDocument.load(bytes);
      const output = await PDFDocument.create();
      const copied = await output.copyPages(source, indices);
      copied.forEach(p => output.addPage(p));
      const name = fileName.replace(/\\.pdf$/i, "") + "-pages-" + indices.length + ".pdf";
      const result = await save(await output.save(), name);
      setNote(result === "cancelled" ? "Экспорт выбранных страниц отменён." : `Создан отдельный PDF: ${indices.length} стр. (${indices.map(i=>i+1).join(", ")}).`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Не удалось извлечь выбранные страницы.");
    } finally { setBusy(false); }
  }

  async function merge(f: File) {
    if (!bytes) return;
    if (f.type !== "application/pdf" || !isPdfImportFileSizeAllowed(f.size) || f.size === 0) {
      setNote("Для объединения выберите PDF размером до 120 МБ.");
      return;
    }
    setBusy(true);
    try {
      const target = await PDFDocument.load(bytes), other = await PDFDocument.load(await f.arrayBuffer());
      const copied = await target.copyPages(other, other.getPageIndices());
      copied.forEach(p => target.addPage(p));
      const updated = await target.save();
      setBytes(updated); setPages(target.getPageCount()); setMatches([]); setMatchIndex(0);
      const result = await save(updated, "unioffice-merged.pdf");
      setNote(result === "cancelled" ? "Файлы объединены в UniPDF; экспорт результата отменён." : "Файлы объединены. Обновлённый документ открыт в UniPDF.");
    } catch { setNote("Не удалось объединить файлы."); }
    finally { setBusy(false); }
  }

  async function searchPdf() {
    if (!bytes || !query.trim()) { setMatches([]); return; }
    const request = ++searchRequest.current;
    setSearching(true); setMatches([]); setMatchIndex(0);
    try {
      const doc = await (pdfjs as any).getDocument({ data: bytes.slice() }).promise;
      const found: number[] = [];
      const needle = query.trim().toLocaleLowerCase();
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        const text = await p.getTextContent();
        const content = text.items.map((item: any) => item.str || "").join(" ").toLocaleLowerCase();
        if (content.includes(needle)) found.push(i);
        if (request !== searchRequest.current) return;
      }
      setMatches(found);
      if (found.length) { setPage(found[0]); setNote(`Найдено на ${found.length} страницах. Перейдите к совпадениям кнопкой «Следующее».`); }
      else setNote("Совпадений не найдено. В сканированных PDF без текстового слоя нужен OCR.");
    } catch { setNote("Не удалось выполнить поиск по этому PDF."); }
    finally { if (request === searchRequest.current) setSearching(false); }
  }

  function nextMatch() {
    if (!matches.length) return;
    const next = (matchIndex + 1) % matches.length;
    setMatchIndex(next); setPage(matches[next]);
  }

  function addNote() {
    const value = noteText.trim();
    if (!value) return;
    setNotes(current => [...current, { id: crypto.randomUUID(), page, text: value, createdAt: new Date().toLocaleString() }]);
    setNoteText("");
  }

  function startSignature(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const x = (event.clientX - rect.left) * canvas.width / rect.width;
    const y = (event.clientY - rect.top) * canvas.height / rect.height;
    signatureDrawing.current = true;
    signatureLastPoint.current = {x,y};
    canvas.setPointerCapture(event.pointerId);
    ctx.beginPath();
    ctx.arc(x, y, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#172554";
    ctx.fill();
    setSignatureReady(true);
  }

  function drawSignature(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!signatureDrawing.current) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    const previous = signatureLastPoint.current;
    if (!ctx || !previous) return;
    const samples = typeof event.nativeEvent.getCoalescedEvents === "function"
      ? event.nativeEvent.getCoalescedEvents() : [event.nativeEvent];
    for (const sample of samples) {
      const x = (sample.clientX - rect.left) * canvas.width / rect.width;
      const y = (sample.clientY - rect.top) * canvas.height / rect.height;
      const midpointX = (previous.x + x) / 2;
      const midpointY = (previous.y + y) / 2;
      const pressure = sample.pointerType === "pen" && sample.pressure > 0
        ? sample.pressure : 0.5;
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      ctx.quadraticCurveTo(previous.x, previous.y, midpointX, midpointY);
      ctx.strokeStyle = "#172554";
      ctx.lineWidth = Math.max(1.1, Math.min(5.5, 1.2 + pressure * 4.3));
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      previous.x = x;
      previous.y = y;
    }
    signatureLastPoint.current = previous;
  }

  function finishSignature(event?: React.PointerEvent<HTMLCanvasElement>) {
    signatureDrawing.current = false;
    signatureLastPoint.current = null;
    if (event && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function clearSignature() {
    const canvas = signatureCanvas.current;
    if (canvas) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureReady(false);
    setSignatureMode(false);
  }

  async function placePdfAnnotation(event: MouseEvent<HTMLCanvasElement>) {
    if (!bytes || (annotationMode === "none" && !signatureMode && formMode === "none") || busy) return;
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xRatio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    setBusy(true);
    try {
      const doc = await PDFDocument.load(bytes);
      const target = doc.getPage(page - 1);
      const { width, height } = target.getSize();
      const x = xRatio * width;
      const y = (1 - yRatio) * height;
      if (formMode === "text") {
        const name = (formFieldName.trim() || "text_field").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 60) + "_" + Date.now().toString(36);
        const field = doc.getForm().createTextField(name);
        field.setFontSize(11);
        field.addToPage(target, { x: Math.max(4, Math.min(width - 184, x)), y: Math.max(4, Math.min(height - 28, y)), width: Math.min(180, width - 8), height: 24, borderWidth: 1 });
        setNote("Интерактивное текстовое поле создано: " + name);
      } else if (formMode === "checkbox") {
        const name = "checkbox_p" + page + "_" + Date.now().toString(36);
        const field = doc.getForm().createCheckBox(name);
        field.addToPage(target, { x: Math.max(4, Math.min(width - 24, x)), y: Math.max(4, Math.min(height - 24, y)), width: 18, height: 18, borderWidth: 1 });
        setNote("Интерактивный флажок создан: " + name);
      } else if (formMode === "dropdown" || formMode === "optionlist") {
        const options = [...new Set(formFieldOptions.split(/[,;]/).map(value => value.trim()).filter(Boolean))].slice(0, 100);
        if (options.length < 2) throw new Error("Для списка укажите не менее двух вариантов через запятую.");
        const name = (formFieldName.trim() || "choice_field").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 60) + "_" + Date.now().toString(36);
        const form = doc.getForm();
        const field = formMode === "dropdown" ? form.createDropdown(name) : form.createOptionList(name);
        field.addOptions(options);
        field.addToPage(target, { x: Math.max(4, Math.min(width - 184, x)), y: Math.max(4, Math.min(height - 64, y)), width: Math.min(180, width - 8), height: 52, borderWidth: 1 });
        setNote((formMode === "dropdown" ? "Выпадающий список" : "Список вариантов") + " создан: " + name);
      } else if (formMode === "radio") {
        const options = [...new Set(formFieldOptions.split(/[,;]/).map(value => value.trim()).filter(Boolean))].slice(0, 30);
        if (options.length < 2) throw new Error("Для группы переключателей укажите не менее двух вариантов.");
        const name = (formFieldName.trim() || "radio_field").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 60) + "_" + Date.now().toString(36);
        const group = doc.getForm().createRadioGroup(name);
        const itemWidth = Math.min(150, (width - 16) / options.length);
        options.forEach((option, index) => group.addOptionToPage(option, target, {
          x: Math.max(4, Math.min(width - itemWidth - 4, x + index * itemWidth)),
          y: Math.max(4, Math.min(height - 22, y - 8)),
          width: Math.max(60, itemWidth), height: 18, borderWidth: 1
        }));
        setNote("Группа переключателей создана: " + name);
      } else if (signatureMode) {
        const pad = signatureCanvas.current;
        if (!pad || !signatureReady) throw new Error("Сначала нарисуйте подпись.");
        const signature = await doc.embedPng(pad.toDataURL("image/png"));
        const signatureWidth = Math.min(190, width * 0.42);
        const signatureHeight = signatureWidth * signature.height / signature.width;
        target.drawImage(signature, { x: Math.max(0, Math.min(width - signatureWidth, x)), y: Math.max(0, Math.min(height - signatureHeight, y - signatureHeight)), width: signatureWidth, height: signatureHeight });
      } else if (annotationMode === "highlight") {
        target.drawRectangle({ x: Math.max(0, Math.min(width - 2, x)), y: Math.max(0, Math.min(height - 16, y - 5)), width: Math.min(120, width - x), height: 18, color: rgb(1, 0.88, 0.12), opacity: 0.34, borderOpacity: 0 });
      } else {
        const value = annotationText.trim();
        if (!value) { setNote("Введите текст комментария перед размещением."); return; }
        const font = await doc.embedFont(StandardFonts.Helvetica);
        target.drawText(value.slice(0, 500), { x: Math.max(4, Math.min(width - 8, x)), y: Math.max(4, Math.min(height - 14, y)), size: 12, font, color: rgb(0.72, 0.08, 0.08), maxWidth: Math.max(40, width - x - 8) });
      }
      const updated = await doc.save();
      setBytes(updated);
      const result = await save(updated, fileName.replace(/\\.pdf$/i, "") + "-annotated.pdf");
      if (formMode === "none") setNote(result === "cancelled" ? "Изменения применены в UniPDF; сохранение файла отменено." : signatureMode ? "Подпись встроена в PDF." : annotationMode === "highlight" ? "Подсветка добавлена в PDF." : "Текстовый комментарий добавлен в PDF.");
      setAnnotationMode("none");
      setFormMode("none");
      if (signatureMode) { clearSignature(); }
    } catch { setNote("Не удалось добавить аннотацию в PDF."); }
    finally { setBusy(false); }
  }

  return <div className="tool-wrap">
    <div className="toolbar-line">
      <button className="tool-btn primary" onClick={() => input.current?.click()}>Открыть PDF</button>
      <label className="tool-btn">Создать PDF из изображений<input hidden type="file" accept="image/png,image/jpeg" multiple disabled={busy} onChange={e => { const files=e.currentTarget.files; if(files?.length) void createPdfFromImages(files); e.currentTarget.value=""; }} /></label>
      <input ref={input} hidden type="file" accept="application/pdf" onChange={e => e.target.files?.[0] && load(e.target.files[0])} />
      <span className="tool-hint">{note} {saveStatus}</span>
      <input ref={projectInput} hidden type="file" accept=".json,application/json" onChange={e => { const file=e.target.files?.[0]; if(file) void openProjectFile(file); e.currentTarget.value=""; }} />
    </div>
    <AIAssistant module="pdf" context={"PDF: "+fileName+"\nСтраниц: "+pages+"\nТекущая страница: "+page+"\nТекст страницы:\n"+aiPageText+"\nЗаметки: "+notes.filter(n=>n.page===page).map(n=>n.text).join("\n")} onApply={action=>{if(action.type==="add_pdf_note"&&typeof action.text==="string"&&bytes){setNotes(current=>[...current,{id:crypto.randomUUID(),page,text:action.text!,createdAt:new Date().toLocaleString()}]);}}}/>
    {bytes ? <>
      <div className="toolbar-line">
        <button className="tool-btn" onClick={()=>void saveCurrentProject()} disabled={!bytes}>Сохранить</button><button className="tool-btn" onClick={()=>void saveProjectFile()}>Сохранить как…</button>
        <button className="tool-btn" onClick={() => projectInput.current?.click()}>Открыть проект UniPDF</button>
        <button className="tool-btn" onClick={()=>void saveCurrentPdfToLibrary()} disabled={!bytes||busy}>В общую библиотеку</button><button className="tool-btn" onClick={()=>void saveInterchangeToLibrary()}>Пакет UniOffice</button>
        <button className="tool-btn" onClick={async () => { try { const result = await save(bytes, fileName); setNote(result === "cancelled" ? "Скачивание оригинального PDF отменено." : "Оригинальный PDF экспортирован."); } catch { setNote("Не удалось экспортировать оригинальный PDF."); } }}>Скачать оригинальный PDF</button>
      </div>
      <div className="pdf-search-bar">
        <input aria-label="Поиск в PDF" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === "Enter" && searchPdf()} placeholder="Найти текст в документе…" />
        <button className="tool-btn" disabled={searching || !query.trim()} onClick={searchPdf}>{searching ? "Ищем…" : "Найти"}</button>
        <button className="tool-btn" disabled={!matches.length} onClick={nextMatch}>Следующее ({matches.length || 0})</button>
        {matches.length > 0 && <span className="tool-hint">Совпадение {matchIndex + 1} из {matches.length}</span>}
      </div>
      <div className="toolbar-line" style={{alignItems:"center",flexWrap:"wrap"}}>
        <strong>Рукописная подпись</strong>
        <canvas ref={signatureCanvas} width={500} height={120} aria-label="Поле для рисования подписи" onPointerDown={startSignature} onPointerMove={drawSignature} onPointerUp={finishSignature} onPointerCancel={finishSignature} onLostPointerCapture={()=>finishSignature()} style={{width:"min(500px,100%)",height:120,border:"1px solid #9ca3af",borderRadius:8,background:"#fff",touchAction:"none"}} />
        <button className="tool-btn" onClick={clearSignature}>Очистить</button>
        <button className={"tool-btn "+(signatureMode?"primary":"")} disabled={!signatureReady || busy} onClick={()=>{setSignatureMode(v=>!v);setAnnotationMode("none");setFormMode("none");}}>Разместить подпись</button>
        {signatureMode && <span className="tool-hint">Нажмите на странице в месте для подписи.</span>}
      </div>
      <div className="toolbar-line" style={{alignItems:"center",flexWrap:"wrap"}}>
      {existingFormFields.length > 0 && <section className="pdf-notes-panel" style={{margin:"12px 0",padding:12}}>
        <h4>Заполнение существующей PDF-формы ({existingFormFields.length})</h4>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:10}}>
          {existingFormFields.map(field=><label key={field.name} style={{display:"grid",gap:4}}>
            <span>{field.name} <small>({field.kind.replace("PDF","")}{field.required ? ", обязательно" : ""}{field.readOnly ? ", только чтение" : ""})</small></span>
            {field.kind==="PDFCheckBox"
              ? <input type="checkbox" disabled={field.readOnly} checked={Boolean(formValues[field.name])} onChange={e=>setFormValues(v=>({...v,[field.name]:e.target.checked}))}/>
              : ["PDFDropdown","PDFOptionList","PDFRadioGroup"].includes(field.kind)
                ? <select multiple={field.multiselect} disabled={field.readOnly} value={field.multiselect ? (Array.isArray(formValues[field.name]) ? formValues[field.name] as string[] : []) : String(formValues[field.name]??"")} onChange={e=>setFormValues(v=>({...v,[field.name]:field.multiselect ? Array.from(e.target.selectedOptions,option=>option.value) : e.target.value}))} style={field.multiselect ? {minHeight:100} : undefined}>
                    {!field.multiselect && <option value="">— Не выбрано —</option>}
                    {field.options.map(option=><option key={option} value={option}>{option}</option>)}
                  </select>
                : field.kind==="PDFTextField" && field.multiline
                  ? <textarea disabled={field.readOnly} maxLength={field.maxLength ?? undefined} value={String(formValues[field.name]??"")} onChange={e=>setFormValues(v=>({...v,[field.name]:e.target.value}))} rows={4}/>
                  : field.kind==="PDFTextField"
                    ? <input disabled={field.readOnly} maxLength={field.maxLength ?? undefined} value={String(formValues[field.name]??"")} onChange={e=>setFormValues(v=>({...v,[field.name]:e.target.value}))}/>
                    : <span className="tool-hint">Этот тип поля пока отображается только для просмотра.</span>}
          </label>)}
        </div>
        <button className="tool-btn primary" disabled={busy || existingFormFields.every(field=>field.readOnly)} onClick={()=>void saveFormValues()} style={{marginTop:10}}>Сохранить заполненную форму</button>
      </section>}
        <strong>Поля PDF-форм</strong>
        <input aria-label="Основа имени текстового поля" value={formFieldName} onChange={e=>setFormFieldName(e.target.value)} placeholder="Имя поля" style={{width:150}} />
        <button className={"tool-btn "+(formMode==="text"?"primary":"")} disabled={busy} onClick={()=>{setFormMode(v=>v==="text"?"none":"text");setAnnotationMode("none");setSignatureMode(false);}}>＋ Текстовое поле</button>
        <button className={"tool-btn "+(formMode==="checkbox"?"primary":"")} disabled={busy} onClick={()=>{setFormMode(v=>v==="checkbox"?"none":"checkbox");setAnnotationMode("none");setSignatureMode(false);}}>＋ Флажок</button>
        <button className={"tool-btn "+(formMode==="dropdown"?"primary":"")} disabled={busy} onClick={()=>{setFormMode(v=>v==="dropdown"?"none":"dropdown");setAnnotationMode("none");setSignatureMode(false);}}>＋ Выпадающий список</button>
        <button className={"tool-btn "+(formMode==="optionlist"?"primary":"")} disabled={busy} onClick={()=>{setFormMode(v=>v==="optionlist"?"none":"optionlist");setAnnotationMode("none");setSignatureMode(false);}}>＋ Список вариантов</button>
        <button className={"tool-btn "+(formMode==="radio"?"primary":"")} disabled={busy} onClick={()=>{setFormMode(v=>v==="radio"?"none":"radio");setAnnotationMode("none");setSignatureMode(false);}}>＋ Переключатели</button>
        {(formMode==="dropdown"||formMode==="optionlist"||formMode==="radio")&&<input aria-label="Варианты поля PDF" value={formFieldOptions} onChange={e=>setFormFieldOptions(e.target.value)} placeholder="Варианты через запятую" style={{minWidth:240}}/>}
        {formMode!=="none"&&<span className="tool-hint">Нажмите на странице, чтобы разместить интерактивное поле формы.</span>}
      </div>
      <div className="toolbar-line">
        <button className={"tool-btn " + (annotationMode === "highlight" ? "primary" : "")} disabled={busy} onClick={() => setAnnotationMode(current => current === "highlight" ? "none" : "highlight")}>Маркер подсветки</button>
        <button className={"tool-btn " + (annotationMode === "text" ? "primary" : "")} disabled={busy} onClick={() => setAnnotationMode(current => current === "text" ? "none" : "text")}>Текстовый комментарий</button>
        {annotationMode === "text" && <input aria-label="Текст PDF-комментария" value={annotationText} onChange={e => setAnnotationText(e.target.value)} placeholder="Текст комментария" />}
        {annotationMode !== "none" && <span className="tool-hint">Нажмите на нужное место страницы PDF, чтобы добавить аннотацию.</span>}
      </div>
      <div className="pdf-controls">
        <button className="tool-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Назад</button>
        <span>{page} / {pages}</span>
        <button className="tool-btn" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Вперёд →</button>
        <button className="tool-btn" disabled={busy} onClick={() => mutate(d => d.getPage(page - 1).setRotation(degrees((d.getPage(page - 1).getRotation().angle + 90) % 360)), "unioffice-rotated.pdf")}>Повернуть страницу</button>
        <button className="tool-btn" disabled={busy || pages <= 1} onClick={() => mutate(d => d.removePage(page - 1), "unioffice-pages-edited.pdf")}>Удалить страницу</button>
        <button className="tool-btn" disabled={busy} onClick={() => mutate(d => { d.insertPage(page, [612, 792]); }, "unioffice-inserted-page.pdf")}>＋ Пустая страница после</button>
        <button className="tool-btn" disabled={busy} onClick={() => mutate(async d => { const [copy] = await d.copyPages(d, [page - 1]); d.insertPage(page, copy); }, "unioffice-duplicated-page.pdf")}>Дублировать страницу</button>
        <button className="tool-btn" disabled={busy || page <= 1} onClick={() => mutate(async d => { const source = await PDFDocument.load(await d.save()); const indices = source.getPageIndices(); [indices[page - 2], indices[page - 1]] = [indices[page - 1], indices[page - 2]]; const reordered = await PDFDocument.create(); const copied = await reordered.copyPages(source, indices); copied.forEach(p => reordered.addPage(p)); const rebuilt = await reordered.save(); const replacement = await PDFDocument.load(rebuilt); d.getPages().forEach((_, i) => d.removePage(0)); const pagesToAdd = await d.copyPages(replacement, replacement.getPageIndices()); pagesToAdd.forEach(p => d.addPage(p)); }, "unioffice-reordered.pdf")}>↑ Переместить выше</button>
        <button className="tool-btn" disabled={busy || page >= pages} onClick={() => mutate(async d => { const source = await PDFDocument.load(await d.save()); const indices = source.getPageIndices(); [indices[page - 1], indices[page]] = [indices[page], indices[page - 1]]; const reordered = await PDFDocument.create(); const copied = await reordered.copyPages(source, indices); copied.forEach(p => reordered.addPage(p)); const rebuilt = await reordered.save(); const replacement = await PDFDocument.load(rebuilt); d.getPages().forEach(() => d.removePage(0)); const pagesToAdd = await d.copyPages(replacement, replacement.getPageIndices()); pagesToAdd.forEach(p => d.addPage(p)); }, "unioffice-reordered.pdf")}>↓ Переместить ниже</button>
        <button className="tool-btn" disabled={busy} onClick={extractPage}>Скачать эту страницу</button>
        <button className="tool-btn" disabled={busy} onClick={()=>void exportPageAsImage()}>Экспорт страницы в PNG</button>
        <input aria-label="Страницы для извлечения" value={pageRange} onChange={e=>setPageRange(e.target.value)} placeholder="Страницы: 1, 3-5" style={{width:150}} />
        <button className="tool-btn" disabled={busy || !pageRange.trim()} onClick={()=>void extractSelectedPages()}>Извлечь выбранные страницы</button>
        <label className="tool-btn">Объединить с…<input hidden type="file" accept="application/pdf" onChange={e => e.target.files?.[0] && merge(e.target.files[0])} /></label>
      </div>
      <div className="pdf-workspace">
        <aside className="pdf-thumbnails" aria-label="Миниатюры страниц" style={{width:150,minWidth:110,maxHeight:"75vh",overflowY:"auto",display:"flex",flexDirection:"column",gap:8,padding:8,borderRight:"1px solid #ddd"}}>
          <strong>Страницы ({pages})</strong>
          {Array.from({length:Math.min(pages,80)},(_,i)=>i+1).map(number=><button key={number} type="button" className={"tool-btn "+(page===number?"primary":"")} onClick={()=>setPage(number)} style={{display:"flex",flexDirection:"column",alignItems:"center",gap:4,padding:6}} aria-label={"Перейти к странице "+number}>
            {thumbnails[number] ? <img src={thumbnails[number]} alt={"Страница "+number} style={{display:"block",maxWidth:"100%",maxHeight:150,objectFit:"contain",background:"#fff"}}/> : <span style={{height:100,display:"grid",placeItems:"center"}}>Загрузка…</span>}
            <span>{number}</span>
          </button>)}
          {pages>80&&<small>Показаны первые 80 страниц для экономии памяти.</small>}
        </aside>
        <div className="pdf-canvas-wrap"><canvas ref={canvas} onClick={placePdfAnnotation} style={{ cursor: annotationMode === "none" && formMode === "none" && !signatureMode ? "default" : "crosshair" }} /></div>
        <aside className="pdf-notes-panel">
          <h4>Заметки к документу</h4>
          <p className="tool-hint">Заметка будет привязана к текущей странице {page}.</p>
          <textarea value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="Напишите заметку…" rows={4} />
          <button className="tool-btn primary" onClick={addNote} disabled={!noteText.trim()}>Добавить заметку</button>
          <div className="pdf-note-list">
            {notes.filter(n => n.page === page).map(n => <article className="pdf-note-card" key={n.id}><small>{n.createdAt}</small><p>{n.text}</p><button className="tool-btn danger" onClick={() => setNotes(current => current.filter(x => x.id !== n.id))}>Удалить</button></article>)}
            {!notes.some(n => n.page === page) && <p className="tool-hint">На этой странице заметок пока нет.</p>}
          </div>
          <p className="pdf-note-disclaimer">Заметки пока хранятся в текущем сеансе UniOffice отдельно от PDF и не встраиваются в скачиваемый файл.</p>
        </aside>
      </div>
    </> : <div className="empty-tool"><h3>Просмотр и обработка PDF</h3><p>Откройте документ. Можно искать текст, добавлять заметки к страницам, листать, поворачивать и удалять страницы, извлекать страницу и объединять два PDF.</p></div>}
  </div>;
}
