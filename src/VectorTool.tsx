import { useEffect, useRef, useState } from "react";
import { loadLocalProject, saveLocalProject } from "./projectStorage";
import { saveFileAs } from "./fileActions";
import AIAssistant from "./AIAssistant";
import type { PointerEvent as ReactPointerEvent } from "react";
import "./tools.css";
import { applySvgAncestorTransforms } from "./svgTransforms";
import { consumeAssetForEditor } from "./assetHandoff";
import { saveBlobToSharedLibrary } from "./sharedAssetStorage";
import { saveInterchangePackageToLibrary } from "./interchange";
import { isValidVectorProject, isVectorSvgImportShapeCountAllowed, isVectorSvgPathDataAllowed, isVectorSvgPathTokenCountAllowed } from "./vectorProjectValidation";
import { createVectorHistoryBaseline } from "./vectorHistory";

type Point = { x: number; y: number; smooth?: boolean; handleIn?: { x: number; y: number }; handleOut?: { x: number; y: number } };
type Shape = {
  id: number;
  kind: "rect" | "ellipse" | "line" | "text" | "curve" | "freehand" | "image";
  x: number; y: number; w: number; h: number;
  color: string; src?: string; fillColor?: string; strokeColor?: string; fillEnabled?: boolean; strokeEnabled?: boolean; text?: string; points?: Point[]; opacity?: number; strokeWidth?: number; strokeDash?: "solid" | "dashed" | "dotted"; lineCap?: "butt" | "round" | "square"; lineJoin?: "miter" | "round" | "bevel"; rotation?: number; skewX?: number; skewY?: number; flipX?: boolean; flipY?: boolean; gradientStart?: string; gradientEnd?: string; gradientType?: "linear" | "radial"; gradientAngle?: number; gradientCenterX?: number; gradientCenterY?: number; gradientRadius?: number; gradientStops?: { offset: number; color: string; opacity?: number }[]; closed?: boolean; curveNodes?: boolean; groupId?: number; fontFamily?: string; fontSize?: number; fontWeight?: "normal" | "bold"; fontStyle?: "normal" | "italic"; textAnchor?: "start" | "middle" | "end"; clipPolygon?: Point[];
};
const WIDTH = 900;
const HEIGHT = 600;

export default function VectorTool() {
  const [shapes, setShapes] = useState<Shape[]>([]);
  const shapeIdCounter = useRef(Date.now());
  const nextShapeId = () => {
    shapeIdCounter.current = Math.max(shapeIdCounter.current + 1, Date.now());
    return shapeIdCounter.current;
  };
  const [projectTitle, setProjectTitle] = useState("Без названия");
  const [saveStatus, setSaveStatus] = useState("Новый проект");
  const [storageReady, setStorageReady] = useState(false);
  const projectInput = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState("#5266dc");
  const [tool, setTool] = useState<Shape["kind"]>("rect");
  const [selected, setSelected] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedNode, setSelectedNode] = useState<{ id: number; index: number } | null>(null);
  const [scalePercent, setScalePercent] = useState(100);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number; ids: number[] } | null>(null);
  const nodeDrag = useRef<{ id: number; index: number; handle?: "in" | "out" } | null>(null);
  const drawing = useRef<number | null>(null);
  const history = useRef<Shape[][]>([[]]);
  const historyIndex = useRef(0);
  const skipHistory = useRef(false);
  const [historyVersion, setHistoryVersion] = useState(0);

  function cloneShape(shape: Shape): Shape {
    return { ...shape, points: shape.points?.map(point => ({
      ...point,
      handleIn: point.handleIn ? { ...point.handleIn } : undefined,
      handleOut: point.handleOut ? { ...point.handleOut } : undefined
    })) };
  }

  function resetDocumentHistory(nextShapes: Shape[]) {
    history.current = createVectorHistoryBaseline(nextShapes, cloneShape);
    historyIndex.current = 0;
    skipHistory.current = true;
    setHistoryVersion(value => value + 1);
  }

  useEffect(() => {
    if (skipHistory.current) { skipHistory.current = false; return; }
    const current = history.current[historyIndex.current];
    if (JSON.stringify(current) === JSON.stringify(shapes)) return;
    const next = history.current.slice(0, historyIndex.current + 1);
    next.push(shapes.map(shape => ({ ...shape, points: shape.points?.map(point => ({ ...point })) })));
    if (next.length > 100) next.shift();
    history.current = next;
    historyIndex.current = next.length - 1;
    setHistoryVersion(value => value + 1);
  }, [shapes]);

  function undo() {
    if (historyIndex.current <= 0) return;
    historyIndex.current -= 1;
    skipHistory.current = true;
    setShapes(history.current[historyIndex.current].map(shape => ({ ...shape, points: shape.points?.map(point => ({ ...point })) })));
    setHistoryVersion(value => value + 1);
  }
  function redo() {
    if (historyIndex.current >= history.current.length - 1) return;
    historyIndex.current += 1;
    skipHistory.current = true;
    setShapes(history.current[historyIndex.current].map(shape => ({ ...shape, points: shape.points?.map(point => ({ ...point })) })));
    setHistoryVersion(value => value + 1);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select") || target?.isContentEditable) return;
      const key = event.key.toLowerCase();
      if (key === "escape") {
        setSelected(null);
        setSelectedIds([]);
        setSelectedNode(null);
        return;
      }
      if (key === "delete" || key === "backspace") {
        const ids = Array.from(selectedTransformIds());
        if (ids.length) {
          event.preventDefault();
          setShapes(items => items.filter(shape => !ids.includes(shape.id)));
          setSelected(null);
          setSelectedIds([]);
          setSelectedNode(null);
        }
        return;
      }
      const directions: Record<string, {x:number;y:number}> = {
        arrowleft:{x:-1,y:0}, arrowright:{x:1,y:0},
        arrowup:{x:0,y:-1}, arrowdown:{x:0,y:1}
      };
      if (directions[key] && selected !== null && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx = directions[key].x * step, dy = directions[key].y * step;
        const ids = selectedIds.length > 1 ? selectedIds : [selected];
        const selectedShapes = shapes.filter(shape => ids.includes(shape.id));
        const groupIds = selectedShapes.flatMap(shape => shape.groupId
          ? shapes.filter(item => item.groupId === shape.groupId).map(item => item.id)
          : [shape.id]);
        const movingIds = new Set([...ids, ...groupIds]);
        setShapes(items => items.map(shape => movingIds.has(shape.id)
          ? { ...shape, x: shape.x + dx, y: shape.y + dy,
              points: shape.points?.map(point => ({
                ...point, x:point.x+dx, y:point.y+dy,
                handleIn:point.handleIn?{x:point.handleIn.x+dx,y:point.handleIn.y+dy}:undefined,
                handleOut:point.handleOut?{x:point.handleOut.x+dx,y:point.handleOut.y+dy}:undefined
              })) }
          : shape));
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (key === "g") {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected();
        else groupSelected();
      }
      else if (key === "z" && event.shiftKey) { event.preventDefault(); redo(); }
      else if (key === "z") { event.preventDefault(); undo(); }
      else if (key === "y") { event.preventDefault(); redo(); }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected, selectedIds, shapes]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await loadLocalProject<any>("univector:current");
        if (cancelled) return;
        if (isValidVectorProject(saved)) {
          shapeIdCounter.current=Math.max(shapeIdCounter.current,...saved.shapes.map((shape:any)=>shape.id+1));
          resetDocumentHistory(saved.shapes);
          setShapes(saved.shapes);
          setProjectTitle(typeof saved.title === "string" ? saved.title : "Без названия");
          setSaveStatus("Восстановлен предыдущий проект");
        }
      } catch { setSaveStatus("Автосохранение недоступно"); }
      finally { if (!cancelled) setStorageReady(true); }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    setSaveStatus("Сохранение…");
    const timer = window.setTimeout(() => {
      saveLocalProject("univector:current", {
        format: "univector-project-v1", title: projectTitle, shapes,
        canvas: { width: WIDTH, height: HEIGHT }, updatedAt: new Date().toISOString()
      }).then(() => setSaveStatus("Сохранено автоматически"))
        .catch(() => setSaveStatus("Не удалось сохранить автоматически"));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [storageReady, shapes, projectTitle]);

  function projectData() {
    return { format: "univector-project-v1", title: projectTitle, shapes,
      canvas: { width: WIDTH, height: HEIGHT }, updatedAt: new Date().toISOString() };
  }
  async function saveInterchangeToLibrary(){try{const savedName=await saveInterchangePackageToLibrary("vector",projectTitle,projectData());setSaveStatus("Пакет сохранён: "+savedName);}catch(error){setSaveStatus(error instanceof Error?error.message:"Не удалось сохранить пакет UniOffice");}}
  async function saveProject() { try { const blob = new Blob([JSON.stringify(projectData(), null, 2)], { type: "application/json" }); const result = await saveFileAs(blob, (projectTitle || "univector-project").replace(/[^a-zа-яё0-9-_]+/gi, "-") + ".univector.json"); setSaveStatus(result === "cancelled" ? "Сохранение отменено" : "Файл проекта сохранён"); } catch { setSaveStatus("Не удалось сохранить проект UniVector"); } }
  async function saveCurrentProject(){try{await saveLocalProject("univector:current",projectData());setSaveStatus("Сохранено");}catch{setSaveStatus("Ошибка сохранения");}}
  function openProject(file: File) {
    if (file.size > 50 * 1024 * 1024) { window.alert("Файл проекта превышает 50 МБ."); return; }
    const reader = new FileReader();
    reader.onerror = () => window.alert("Не удалось прочитать проект.");
    reader.onabort = () => window.alert("Чтение проекта отменено.");
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || ""));
        const valid = isValidVectorProject(data);
        if (!valid) throw new Error("Файл не является корректным проектом UniVector.");
        shapeIdCounter.current=Math.max(shapeIdCounter.current,...data.shapes.map((shape:any)=>shape.id+1));
        resetDocumentHistory(data.shapes);
        setShapes(data.shapes);
        setSelected(null);
        setSelectedIds([]);
        setSelectedNode(null);
        setProjectTitle(typeof data.title === "string" ? data.title : "Без названия");
        setSaveStatus("Проект открыт");
      } catch (error) { window.alert(error instanceof Error ? error.message : "Не удалось открыть проект."); }
    };
    reader.readAsText(file);
  }


  function pointFromEvent(event: ReactPointerEvent<SVGSVGElement>): Point {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * WIDTH / rect.width, y: (event.clientY - rect.top) * HEIGHT / rect.height };
  }
  function add() {
    const id = nextShapeId();
    const shape: Shape = { id, kind: tool, x: 120, y: 110, w: 170, h: 110, color,
      text: tool === "text" ? "Ваш текст" : undefined,
      points: tool === "curve" ? [{x:130,y:330},{x:250,y:180},{x:390,y:480},{x:520,y:300}] : undefined };
    setShapes(items => [...items, shape]);
    setSelected(id);
  }
  function importSvg(file: File) {
    if (file.size > 20 * 1024 * 1024) { window.alert("SVG-файл превышает 20 МБ."); return; }
    const reader = new FileReader();
    reader.onerror = () => window.alert("Не удалось прочитать SVG.");
    reader.onabort = () => window.alert("Чтение SVG отменено.");
    reader.onload = () => {
      try {
        const xml = new DOMParser().parseFromString(String(reader.result || ""), "image/svg+xml");
        if (xml.querySelector("parsererror") || xml.documentElement.localName !== "svg") throw new Error("Некорректный SVG-файл.");
        // Expand simple local <use> references before importing objects so reusable
        // symbols and icons become ordinary editable vector elements.
        const useNodes = Array.from(xml.querySelectorAll("use"));
        if (useNodes.length > 500) throw new Error("Слишком много ссылок SVG <use> (максимум 500).");
        for (const use of useNodes) {
          const href = use.getAttribute("href") || use.getAttribute("xlink:href") || "";
          const ref = href.match(/^#([A-Za-z_][\w:.-]*)$/);
          if (!ref) continue;
          const target = Array.from(xml.querySelectorAll("[id]")).find(element => element.getAttribute("id") === ref[1]);
          if (!target || target === use || target.localName === "use" || target.localName === "symbol" || target.localName === "svg" || target.querySelector("use")) continue;
          if (!["g","rect","circle","ellipse","line","text","polyline","polygon","image"].includes(target.localName)) continue;
          const wrapper = xml.createElementNS("http://www.w3.org/2000/svg", "g");
          for (const attribute of Array.from(use.attributes)) {
            if (["href","xlink:href","id","x","y","width","height","transform"].includes(attribute.name)) continue;
            wrapper.setAttribute(attribute.name, attribute.value);
          }
          const x = Number(use.getAttribute("x") || 0), y = Number(use.getAttribute("y") || 0);
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          const transform = [use.getAttribute("transform") || "", (x || y) ? `translate(${x} ${y})` : ""].filter(Boolean).join(" ");
          if (transform) wrapper.setAttribute("transform", transform);
          wrapper.appendChild(target.cloneNode(true));
          use.parentNode?.replaceChild(wrapper, use);
        }
        const nodes = Array.from(xml.querySelectorAll("rect,circle,ellipse,line,text,polyline,polygon,image"));
        if (!nodes.length) throw new Error("В SVG не найдены поддерживаемые объекты.");
        if (!isVectorSvgImportShapeCountAllowed(nodes.length, shapes.length)) {
          throw new Error("В SVG слишком много объектов. За один импорт можно добавить не более 5 000 объектов и не превысить общий лимит 10 000.");
        }
        const baseId = shapes.reduce((max, shape) => Math.max(max, shape.id), 0);
        type ImportedGradient = { start: string; end: string; stops: { offset: number; color: string; opacity?: number }[]; type: "linear" | "radial"; angle?: number; cx?: number; cy?: number; radius?: number };
        const gradientNodes = new Map<string, Element>();
        Array.from(xml.querySelectorAll("linearGradient,radialGradient")).forEach(node => {
          const id = node.getAttribute("id");
          if (id) gradientNodes.set(id, node);
        });
        const gradientDefinitions = new Map<string, ImportedGradient>();
        const resolvingGradients = new Set<string>();
        const stopColor = (stop: Element) => {
          const inline = stop.getAttribute("style") || "";
          const styleColor = inline.split(";").map(part => part.trim()).find(part => part.startsWith("stop-color:"))?.slice(11).trim();
          const value = styleColor || stop.getAttribute("stop-color") || "#5266dc";
          return /^#[0-9a-f]{3,8}$/i.test(value) || /^(black|white|red|blue|green|gray|grey)$/i.test(value) ? value : "#5266dc";
        };
        const resolveGradient = (id: string, depth = 0): ImportedGradient | undefined => {
          if (gradientDefinitions.has(id)) return gradientDefinitions.get(id);
          const node = gradientNodes.get(id);
          if (!node || depth > 12 || resolvingGradients.has(id)) return undefined;
          resolvingGradients.add(id);
          const href = node.getAttribute("href") || node.getAttributeNS("http://www.w3.org/1999/xlink", "href") || node.getAttribute("xlink:href") || "";
          const parentId = href.startsWith("#") ? href.slice(1) : "";
          const inherited = parentId ? resolveGradient(parentId, depth + 1) : undefined;
          const ownStops = Array.from(node.children).filter(child => child.localName === "stop").slice(0, 32);
          const stops = ownStops.length ? ownStops.map(stop => {
            const offsetValue = stop.getAttribute("offset") || "0";
            const offset = offsetValue.endsWith("%") ? Number(offsetValue.slice(0, -1)) : Number(offsetValue) * 100;
            const inline = stop.getAttribute("style") || "";
            const opacityText = inline.split(";").map(part => part.trim()).find(part => part.startsWith("stop-opacity:"))?.slice(13).trim();
            const opacityValue = Number(opacityText || stop.getAttribute("stop-opacity") || 1);
            return { offset: Math.max(0, Math.min(100, Number.isFinite(offset) ? offset : 0)), color: stopColor(stop), opacity: Number.isFinite(opacityValue) ? Math.max(0, Math.min(1, opacityValue)) : 1 };
          }) : (inherited?.stops || []);
          const percent = (name: string, fallback: number) => {
            const value = node.getAttribute(name);
            if (value === null) return fallback;
            const parsed = Number(value.replace("%", ""));
            return Number.isFinite(parsed) ? parsed : fallback;
          };
          const type = node.localName === "radialGradient" ? "radial" : "linear";
          const parentType = inherited?.type || type;
          const x1 = percent("x1", 0), y1 = percent("y1", 0);
          const x2 = percent("x2", 100), y2 = percent("y2", 0);
          const resolved: ImportedGradient = {
            start: stops[0]?.color || inherited?.start || "#5266dc",
            end: stops[stops.length - 1]?.color || inherited?.end || "#ffffff",
            stops: stops.length ? stops : [{ offset: 0, color: "#5266dc" }, { offset: 100, color: "#ffffff" }],
            type,
            angle: node.hasAttribute("x1") || node.hasAttribute("y1") || node.hasAttribute("x2") || node.hasAttribute("y2") ? Math.atan2(y2-y1, x2-x1) * 180 / Math.PI : (inherited?.angle ?? 0),
            cx: percent("cx", inherited?.cx ?? 50),
            cy: percent("cy", inherited?.cy ?? 50),
            radius: percent("r", inherited?.radius ?? 70)
          };
          resolvingGradients.delete(id);
          gradientDefinitions.set(id, resolved);
          return resolved;
        };
        gradientNodes.forEach((_node, id) => { resolveGradient(id); });
        const clipDefinitions = new Map<string, Element>();
        Array.from(xml.querySelectorAll("clipPath")).forEach(clip => {
          const id = clip.getAttribute("id");
          if (id) clipDefinitions.set(id, clip);
        });
        const parseClipPolygon = (node: Element): Point[] | undefined => {
          let clipNode: Element | null = node; let reference = ""; while (clipNode && !reference) { const inline = clipNode.getAttribute("style")?.split(";").map(part => part.trim()).find(part => part.startsWith("clip-path:"))?.slice(10).trim(); reference = inline || clipNode.getAttribute("clip-path") || ""; clipNode = clipNode.parentElement; }
          const match = reference.match(/^url\(#([^)]+)\)$/);
          if (!match) return undefined;
          const clipSource = clipDefinitions.get(match[1]);
          if (!clipSource) return undefined;
          // Work on a detached copy so resolving <use> never mutates the source SVG.
          const clip = clipSource.cloneNode(true) as Element;
          const useNodes = Array.from(clip.querySelectorAll("use"));
          if (useNodes.length > 16) return undefined;
          for (const use of useNodes) {
            const href = use.getAttribute("href") || use.getAttribute("xlink:href") || "";
            const ref = href.match(/^#([A-Za-z_][\w:.-]*)$/);
            if (!ref) return undefined;
            const target = Array.from(xml.querySelectorAll("[id]")).find(element => element.getAttribute("id") === ref[1]);
            if (!target || target.localName === "use" || target.localName === "clipPath" || target.closest("clipPath")) return undefined;
            const clone = target.cloneNode(true) as Element;
            if (!["rect", "polygon", "circle", "ellipse", "path", "g"].includes(clone.localName)) return undefined;
            const wrapper = xml.createElementNS("http://www.w3.org/2000/svg", "g");
            const x = Number(use.getAttribute("x") || 0), y = Number(use.getAttribute("y") || 0);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
            const transforms = [use.getAttribute("transform") || "", (x || y) ? `translate(${x} ${y})` : ""].filter(Boolean);
            if (transforms.length) wrapper.setAttribute("transform", transforms.join(" "));
            wrapper.appendChild(clone);
            use.parentNode?.replaceChild(wrapper, use);
          }
          // Accept nested group wrappers when exactly one drawable silhouette remains.
          // Separate silhouettes require a compound-mask model and are not flattened.
          const supportedClipNodes = Array.from(clip.querySelectorAll("rect, polygon, circle, ellipse, path"));
          if (supportedClipNodes.length !== 1) return undefined;
          const primitive = supportedClipNodes[0];
          const bbox = (() => {
            const attr = (key: string, fallback = 0) => { const value = Number(node.getAttribute(key)); return Number.isFinite(value) ? value : fallback; };
            if (node.localName === "circle") { const r=attr("r",1),cx=attr("cx"),cy=attr("cy"); return {x:cx-r,y:cy-r,w:r*2,h:r*2}; }
            if (node.localName === "ellipse") { const rx=attr("rx",1),ry=attr("ry",1),cx=attr("cx"),cy=attr("cy"); return {x:cx-rx,y:cy-ry,w:rx*2,h:ry*2}; }
            if (node.localName === "line") { const x1=attr("x1"),y1=attr("y1"),x2=attr("x2"),y2=attr("y2"); return {x:Math.min(x1,x2),y:Math.min(y1,y2),w:Math.max(1,Math.abs(x2-x1)),h:Math.max(1,Math.abs(y2-y1))}; }
            if (node.localName === "text") { const size=Number(node.getAttribute("font-size")||30); return {x:attr("x"),y:attr("y")-size,w:300,h:Math.max(40,size*1.5)}; }
            if (node.localName === "polygon" || node.localName === "polyline") {
              const values=(node.getAttribute("points")||"").trim().split(/[\s,]+/).map(Number);
              if(values.length>=4&&values.length%2===0&&values.every(Number.isFinite)){const xs=values.filter((_v,i)=>i%2===0),ys=values.filter((_v,i)=>i%2===1);const x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(1,Math.max(...xs)-x),h:Math.max(1,Math.max(...ys)-y)};}
            }
            return {x:attr("x"),y:attr("y"),w:Math.max(1,attr("width",1)),h:Math.max(1,attr("height",1))};
          })();
          const points: Point[] = [];
          const addPoint = (x:number,y:number) => {
            const objectBox = clip.getAttribute("clipPathUnits") !== "userSpaceOnUse";
            points.push({x:objectBox?x:(x-bbox.x)/bbox.w,y:objectBox?y:(y-bbox.y)/bbox.h});
          };
          if (primitive.localName === "rect") {
            const x=Number(primitive.getAttribute("x")||0),y=Number(primitive.getAttribute("y")||0),w=Number(primitive.getAttribute("width")||0),h=Number(primitive.getAttribute("height")||0);
            if (![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return undefined;
            let rx=Number(primitive.getAttribute("rx")||primitive.getAttribute("ry")||0);
            let ry=Number(primitive.getAttribute("ry")||primitive.getAttribute("rx")||0);
            if(!Number.isFinite(rx)||!Number.isFinite(ry))return undefined;
            rx=Math.max(0,Math.min(w/2,rx));ry=Math.max(0,Math.min(h/2,ry));
            if(rx===0||ry===0){addPoint(x,y);addPoint(x+w,y);addPoint(x+w,y+h);addPoint(x,y+h);}
            else {
              const corners=[{cx:x+w-rx,cy:y+ry,start:-Math.PI/2},{cx:x+w-rx,cy:y+h-ry,start:0},{cx:x+rx,cy:y+h-ry,start:Math.PI/2},{cx:x+rx,cy:y+ry,start:Math.PI}];
              corners.forEach(corner=>{for(let step=0;step<=8;step++){const angle=corner.start+step*Math.PI/16;addPoint(corner.cx+Math.cos(angle)*rx,corner.cy+Math.sin(angle)*ry);}});
            }
          } else if (primitive.localName === "polygon") {
            const pointsData=primitive.getAttribute("points")||"";
            if (!isVectorSvgPathDataAllowed(pointsData.length)) throw new Error("SVG-многоугольник слишком сложный (максимум 100 000 символов).");
            const values=pointsData.trim().split(/[\s,]+/).map(Number);
            if (!isVectorSvgPathTokenCountAllowed(values.length)) throw new Error("SVG-многоугольник содержит слишком много точек.");
            if (!isVectorSvgPathDataAllowed((primitive.getAttribute("points") || "").length)) throw new Error("SVG-многоугольник слишком сложный (максимум 100 000 символов).");
            if (!isVectorSvgPathTokenCountAllowed(values.length)) throw new Error("SVG-многоугольник содержит слишком много точек.");
            if(values.length<6||values.length%2||!values.every(Number.isFinite))return undefined;
            for(let i=0;i<values.length;i+=2)addPoint(values[i],values[i+1]);
          } else if (primitive.localName === "circle" || primitive.localName === "ellipse") {
            const cx=Number(primitive.getAttribute("cx")||0),cy=Number(primitive.getAttribute("cy")||0);
            const rx=primitive.localName==="circle"?Number(primitive.getAttribute("r")||0):Number(primitive.getAttribute("rx")||0);
            const ry=primitive.localName==="circle"?rx:Number(primitive.getAttribute("ry")||0);
            if(![cx,cy,rx,ry].every(Number.isFinite)||rx<=0||ry<=0)return undefined;
            for(let i=0;i<48;i++){const angle=i*Math.PI/24;addPoint(cx+Math.cos(angle)*rx,cy+Math.sin(angle)*ry);}
          } else if (primitive.localName === "path") {
            const pathData=primitive.getAttribute("d")||"";
            if (!isVectorSvgPathDataAllowed(pathData.length)) throw new Error("SVG-контур слишком сложный (максимум 100 000 символов на контур).");
            const tokens=pathData.match(/[a-zA-Z]|[-+]?(?:\d*\.)?\d+(?:[eE][-+]?\d+)?/g)||[];
            if (!isVectorSvgPathTokenCountAllowed(tokens.length)) throw new Error("SVG-контур содержит слишком много команд.");
            if (!isVectorSvgPathDataAllowed((primitive.getAttribute("d") || "").length)) throw new Error("SVG-контур слишком сложный (максимум 100 000 символов на контур).");
            if (!isVectorSvgPathTokenCountAllowed(tokens.length)) throw new Error("SVG-контур содержит слишком много команд.");
            if(!tokens.length||tokens.some(token=>/^[a-zA-Z]$/.test(token)&&!/[MmLlHhVvCcQqSsTtZzAa]/.test(token)))return undefined;
            let command="",x=0,y=0,startX=0,startY=0,i=0,lastCubicX=0,lastCubicY=0,lastQuadraticX=0,lastQuadraticY=0,lastSegmentCommand="";
            while(i<tokens.length){
              if(/^[a-zA-Z]$/.test(tokens[i]))command=tokens[i++];
              if(!command)return undefined;
              if(command==="Z"||command==="z"){x=startX;y=startY;lastSegmentCommand="Z";command="";continue;}
              const relative=command===command.toLowerCase();
              if(command==="M"||command==="m"||command==="L"||command==="l"){
                if(i+1>=tokens.length)return undefined;
                const nx=Number(tokens[i++]),ny=Number(tokens[i++]);if(!Number.isFinite(nx)||!Number.isFinite(ny))return undefined;
                x=relative?x+nx:nx;y=relative?y+ny:ny;
                if(command==="M"||command==="m"){startX=x;startY=y;command=relative?"l":"L";}lastSegmentCommand="L";
                addPoint(x,y);
              } else if(command==="H"||command==="h"){
                const nx=Number(tokens[i++]);if(!Number.isFinite(nx))return undefined;x=relative?x+nx:nx;addPoint(x,y);lastSegmentCommand="H";
              } else if(command==="V"||command==="v"){
                const ny=Number(tokens[i++]);if(!Number.isFinite(ny))return undefined;y=relative?y+ny:ny;addPoint(x,y);lastSegmentCommand="V";
              } else if(command==="C"||command==="c"){
                if(i+5>=tokens.length)return undefined;
                const values=tokens.slice(i,i+6).map(Number);i+=6;if(!values.every(Number.isFinite))return undefined;
                const x0=x,y0=y,c1x=relative?x0+values[0]:values[0],c1y=relative?y0+values[1]:values[1],c2x=relative?x0+values[2]:values[2],c2y=relative?y0+values[3]:values[3],x3=relative?x0+values[4]:values[4],y3=relative?y0+values[5]:values[5];
                for(let step=1;step<=16;step++){const t=step/16,u=1-t;addPoint(u*u*u*x0+3*u*u*t*c1x+3*u*t*t*c2x+t*t*t*x3,u*u*u*y0+3*u*u*t*c1y+3*u*t*t*c2y+t*t*t*y3);}
                x=x3;y=y3;lastCubicX=c2x;lastCubicY=c2y;lastSegmentCommand="C";
              } else if(command==="Q"||command==="q"||command==="T"||command==="t"){
                const smooth=command==="T"||command==="t";const count=smooth?2:4;if(i+count-1>=tokens.length)return undefined;
                const values=tokens.slice(i,i+count).map(Number);i+=count;if(!values.every(Number.isFinite))return undefined;
                const x0=x,y0=y;
                const cx=smooth?(lastSegmentCommand==="Q"||lastSegmentCommand==="T"?2*x0-lastQuadraticX:x0):(relative?x0+values[0]:values[0]),cy=smooth?(lastSegmentCommand==="Q"||lastSegmentCommand==="T"?2*y0-lastQuadraticY:y0):(relative?y0+values[1]:values[1]);
                const controlX=cx,controlY=cy;
                const x2=smooth?(relative?x0+values[0]:values[0]):(relative?x0+values[2]:values[2]),y2=smooth?(relative?y0+values[1]:values[1]):(relative?y0+values[3]:values[3]);
                for(let step=1;step<=16;step++){const t=step/16,u=1-t;addPoint(u*u*x0+2*u*t*controlX+t*t*x2,u*u*y0+2*u*t*controlY+t*t*y2);}
                x=x2;y=y2;lastQuadraticX=controlX;lastQuadraticY=controlY;lastSegmentCommand=smooth?"T":"Q";
              } else if(command==="S"||command==="s"){
                if(i+3>=tokens.length)return undefined;
                const values=tokens.slice(i,i+4).map(Number);i+=4;if(!values.every(Number.isFinite))return undefined;
                const x0=x,y0=y;
                const c1x=lastSegmentCommand==="C"||lastSegmentCommand==="S"?2*x0-lastCubicX:x0,c1y=lastSegmentCommand==="C"||lastSegmentCommand==="S"?2*y0-lastCubicY:y0;
                const c2x=relative?x0+values[0]:values[0],c2y=relative?y0+values[1]:values[1],x3=relative?x0+values[2]:values[2],y3=relative?y0+values[3]:values[3];
                for(let step=1;step<=16;step++){const t=step/16,u=1-t;addPoint(u*u*u*x0+3*u*u*t*c1x+3*u*t*t*c2x+t*t*t*x3,u*u*u*y0+3*u*u*t*c1y+3*u*t*t*c2y+t*t*t*y3);}
                x=x3;y=y3;lastCubicX=c2x;lastCubicY=c2y;lastSegmentCommand="S";
              } else if(command==="A"||command==="a"){
                if(i+6>=tokens.length)return undefined;
                const values=tokens.slice(i,i+7).map(Number);i+=7;
                if(!values.every(Number.isFinite))return undefined;
                let [rx,ry,rotation,largeArcFlag,sweepFlag,px,py]=values;
                if(![0,1].includes(largeArcFlag)||![0,1].includes(sweepFlag))return undefined;
                const x0=x,y0=y;
                const x1=relative?x0+px:px,y1=relative?y0+py:py;
                rx=Math.abs(rx);ry=Math.abs(ry);
                if(rx===0||ry===0){x=x1;y=y1;addPoint(x,y);lastSegmentCommand="A";continue;}
                if(x0===x1&&y0===y1){lastSegmentCommand="A";continue;}
                const phi=rotation*Math.PI/180,cosPhi=Math.cos(phi),sinPhi=Math.sin(phi);
                const dx=(x0-x1)/2,dy=(y0-y1)/2;
                const xp=cosPhi*dx+sinPhi*dy,yp=-sinPhi*dx+cosPhi*dy;
                const scale=xp*xp/(rx*rx)+yp*yp/(ry*ry);
                if(scale>1){const factor=Math.sqrt(scale);rx*=factor;ry*=factor;}
                const numerator=Math.max(0,rx*rx*ry*ry-rx*rx*yp*yp-ry*ry*xp*xp);
                const denominator=rx*rx*yp*yp+ry*ry*xp*xp;
                const sign=(largeArcFlag===sweepFlag)?-1:1;
                const coefficient=denominator===0?0:sign*Math.sqrt(numerator/denominator);
                const cxp=coefficient*(rx*yp/ry),cyp=coefficient*(-ry*xp/rx);
                const cx=cosPhi*cxp-sinPhi*cyp+(x0+x1)/2;
                const cy=sinPhi*cxp+cosPhi*cyp+(y0+y1)/2;
                const angle=(ux:number,uy:number,vx:number,vy:number)=>{
                  return Math.atan2(ux*vy-uy*vx,ux*vx+uy*vy);
                };
                const ux=(xp-cxp)/rx,uy=(yp-cyp)/ry,vx=(-xp-cxp)/rx,vy=(-yp-cyp)/ry;
                const startAngle=angle(1,0,ux,uy);
                let deltaAngle=angle(ux,uy,vx,vy);
                if(!sweepFlag&&deltaAngle>0)deltaAngle-=Math.PI*2;
                if(sweepFlag&&deltaAngle<0)deltaAngle+=Math.PI*2;
                const steps=Math.max(8,Math.ceil(Math.abs(deltaAngle)/(Math.PI/24)));
                for(let step=1;step<=steps;step++){
                  const theta=startAngle+deltaAngle*step/steps;
                  addPoint(cx+rx*cosPhi*Math.cos(theta)-ry*sinPhi*Math.sin(theta),cy+rx*sinPhi*Math.cos(theta)+ry*cosPhi*Math.sin(theta));
                }
                x=x1;y=y1;lastSegmentCommand="A";
              }
            }
          } else return undefined;
          const transformed=applySvgAncestorTransforms({x:0,y:0,w:1,h:1,kind:"freehand",points},primitive).points||points;
          return transformed.length>=3&&transformed.length<=2048&&transformed.every(point=>Number.isFinite(point.x)&&Number.isFinite(point.y)&&Math.abs(point.x)<=10000&&Math.abs(point.y)<=10000)?transformed:undefined;
        };
        const imported: Shape[] = nodes.slice(0, 2000).map((node, index) => {
          const n = (key: string, fallback = 0) => {
            const value = Number(node.getAttribute(key));
            return Number.isFinite(value) ? value : fallback;
          };
          const styleValue=(name:string)=>{let current:Element|null=node;while(current){const inline=current.getAttribute("style")?.split(";").map(part=>part.trim()).find(part=>part.startsWith(name+":"))?.slice(name.length+1).trim();const value=inline||current.getAttribute(name);if(value)return value;current=current.parentElement;}return "";};
          const colorValue = styleValue("fill") || styleValue("stroke") || "#5266dc";
          const color = /^#[0-9a-f]{3,8}$/i.test(colorValue) ? colorValue : "#5266dc";
          const fillValue=styleValue("fill"),strokeValue=styleValue("stroke");
          const gradientMatch = fillValue.match(/^url\(#([^)]+)\)$/);
          const gradient = gradientMatch ? gradientDefinitions.get(gradientMatch[1]) : undefined;
          const safeColor=(value:string,fallback:string)=>/^#[0-9a-f]{3,8}$/i.test(value)||/^(black|white|red|blue|green|gray|grey)$/i.test(value)?value:fallback;
          const numericStyle=(name:string,fallback:number)=>{const value=Number(styleValue(name));return styleValue(name)!==""&&Number.isFinite(value)?value:fallback;};
          const importedStyle={fillColor:safeColor(fillValue,"#5266dc"),strokeColor:safeColor(strokeValue,"#5266dc"),fillEnabled:fillValue!=="none"&&node.localName!=="line",strokeEnabled:strokeValue!=="none",strokeWidth:Math.max(0,Math.min(100,numericStyle("stroke-width",1))),opacity:Math.max(0,Math.min(1,numericStyle("opacity",1))),strokeDash:styleValue("stroke-dasharray")&&styleValue("stroke-dasharray")!=="none"?"dashed" as const:"solid" as const,lineCap:(["butt","round","square"].includes(styleValue("stroke-linecap"))?styleValue("stroke-linecap"):"round") as Shape["lineCap"],lineJoin:(["miter","round","bevel"].includes(styleValue("stroke-linejoin"))?styleValue("stroke-linejoin"):"round") as Shape["lineJoin"],...(gradient?{gradientStart:gradient.start,gradientEnd:gradient.end,gradientStops:gradient.stops,gradientType:gradient.type,gradientAngle:gradient.angle,gradientCenterX:gradient.cx,gradientCenterY:gradient.cy,gradientRadius:gradient.radius}:{}),...(parseClipPolygon(node)?{clipPolygon:parseClipPolygon(node)}:{})};
          const id = baseId + index + 1;
          switch (node.localName) {
            case "rect": return {id,kind:"rect",x:n("x"),y:n("y"),w:n("width",1),h:n("height",1),color,...importedStyle};
            case "circle": { const r=n("r",1), x=n("cx")-r, y=n("cy")-r; return {id,kind:"ellipse",x,y,w:r*2,h:r*2,color,...importedStyle}; }
            case "ellipse": { const rx=n("rx",1), ry=n("ry",1); return {id,kind:"ellipse",x:n("cx")-rx,y:n("cy")-ry,w:rx*2,h:ry*2,color,...importedStyle}; }
            case "line": return {id,kind:"line",x:n("x1"),y:n("y1"),w:n("x2")-n("x1"),h:n("y2")-n("y1"),color,...importedStyle};
            case "text": { const family=styleValue("font-family").replace(/["']/g,"").trim(); const allowed=["Arial","sans-serif","serif","Georgia","Times New Roman","Verdana","Courier New"]; const lines=Array.from(node.children).filter(child=>child.localName==="tspan").map(child=>child.textContent||""); const textValue=(lines.length?lines.join("\n"):node.textContent||"").slice(0,2000); const fontSize=Math.max(6,Math.min(200,numericStyle("font-size",30))); return {id,kind:"text",x:n("x"),y:n("y")-24,w:300,h:Math.max(40,fontSize*1.2*Math.max(1,textValue.split(/\r?\n/).length)),color,text:textValue,fontFamily:allowed.includes(family)?family:"Arial",fontSize,fontWeight:/^(bold|[6-9]00)$/i.test(styleValue("font-weight"))?"bold" as const:"normal" as const,fontStyle:styleValue("font-style")==="italic"?"italic" as const:"normal" as const,textAnchor:styleValue("text-anchor")==="middle"?"middle" as const:styleValue("text-anchor")==="end"?"end" as const:"start" as const,...importedStyle}; }
            case "image": {
              const source=node.getAttribute("href") || node.getAttributeNS("http://www.w3.org/1999/xlink","href") || "";
              if(!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(source)) return {id,kind:"rect",x:n("x"),y:n("y"),w:n("width",1),h:n("height",1),color:"#d1d5db"};
              return {id,kind:"image",x:n("x"),y:n("y"),w:n("width",1),h:n("height",1),color,src:source};
            }
            case "polyline": case "polygon": {
              const raw=(node.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
              const points: Point[]=[];
              for(let i=0;i+1<raw.length;i+=2) if(Number.isFinite(raw[i]) && Number.isFinite(raw[i+1])) points.push({x:raw[i],y:raw[i+1]});
              const closed=node.localName==="polygon";
              const fillValue=node.getAttribute("fill"),strokeValue=node.getAttribute("stroke");
              const safeSvgColor=(value:string|null,fallback:string)=>value&&(/^#[0-9a-f]{3,8}$/i.test(value)||/^(black|white|red|blue|green|gray|grey)$/i.test(value))?value:fallback;
              const fillColor=safeSvgColor(fillValue,closed?"#000000":"#5266dc"),strokeColor=safeSvgColor(strokeValue,"#5266dc");
              const strokeWidth=Math.max(0,Math.min(100,Number(node.getAttribute("stroke-width"))||1));
              return {id,kind:"freehand",x:0,y:0,w:0,h:0,color,points,closed,fillColor,strokeColor,strokeWidth,fillEnabled:closed&&fillValue!=="none",strokeEnabled:!!strokeValue&&strokeValue!=="none"};
            }
            default: return {id,kind:"rect",x:0,y:0,w:1,h:1,color};
          }
        });
        const transformed = imported.map((shape, index) => applySvgAncestorTransforms(shape, nodes[index]));
        // UniVector currently supports one editable group level. Flatten nested SVG
        // groups into their outermost <g>, so artwork that was grouped together
        // remains selectable and transformable as one unit after import.
        const outerGroupFor = (node: Element): Element | null => {
          let current: Element | null = node.parentElement;
          let outer: Element | null = null;
          while (current && current !== xml.documentElement) {
            if (current.localName === "g") outer = current;
            current = current.parentElement;
          }
          return outer;
        };
        const groupMembers = new Map<Element, number[]>();
        nodes.slice(0, transformed.length).forEach((node, index) => {
          const group = outerGroupFor(node);
          if (!group) return;
          const members = groupMembers.get(group) || [];
          members.push(transformed[index].id);
          groupMembers.set(group, members);
        });
        const groupIds = new Map<Element, number>();
        let nextGroupId = Math.max(Date.now(), ...shapes.map(shape => shape.groupId || 0)) + 1;
        Array.from(groupMembers.keys()).forEach(group => {
          while (shapes.some(shape => shape.groupId === nextGroupId) || Array.from(groupIds.values()).includes(nextGroupId)) nextGroupId++;
          groupIds.set(group, nextGroupId++);
        });
        const importedWithGroups = transformed.map((shape, index) => {
          const group = outerGroupFor(nodes[index]);
          const members = group ? groupMembers.get(group) : undefined;
          return members && members.length > 1 ? { ...shape, groupId: groupIds.get(group!) } : shape;
        });
        shapeIdCounter.current=Math.max(shapeIdCounter.current,...importedWithGroups.map(shape=>shape.id+1));
        setShapes(current => [...current, ...importedWithGroups]);
        setSelected(importedWithGroups[0]?.id ?? null);
        // Keep the complete imported artwork selected so it can be moved or
        // styled together immediately; imported SVG groups remain identifiable
        // after the initial whole-artwork selection is cleared.
        setSelectedIds(importedWithGroups.map(shape => shape.id));
        setSaveStatus("SVG импортирован: " + importedWithGroups.length + " объектов; группы сохранены");
      } catch (error) { window.alert(error instanceof Error ? error.message : "Не удалось импортировать SVG."); }
    };
    reader.readAsText(file);
  }

  useEffect(() => {
    if (!storageReady) return;
    const consumePending = async () => {
      const file = await consumeAssetForEditor("vector");
      if (file) {
        if (/\.univector\.json$/i.test(file.name)) openProject(file);
        else importSvg(file);
      }
    };
    void consumePending();
    const onNavigate = (event: Event) => {
      if ((event as CustomEvent<{ target?: string }>).detail?.target === "vector") void consumePending();
    };
    window.addEventListener("unioffice:navigate-editor", onNavigate);
    return () => window.removeEventListener("unioffice:navigate-editor", onNavigate);
  }, [storageReady]);

  function exportSvg() {
    if (!svg.current) return;
    const copy = svg.current.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.querySelectorAll(".vector-selection,.vector-node,.vector-handle").forEach(el => el.remove());
    const blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "unioffice-vector.svg"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function saveSvgToLibrary() {
    if (!svg.current) return;
    const copy=svg.current.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns","http://www.w3.org/2000/svg");
    copy.querySelectorAll(".vector-selection,.vector-node,.vector-handle").forEach(el=>el.remove());
    try {
      await saveBlobToSharedLibrary(new Blob([new XMLSerializer().serializeToString(copy)],{type:"image/svg+xml;charset=utf-8"}),(projectTitle||"unioffice-vector")+".svg");
      window.alert("SVG сохранён в общей библиотеке материалов.");
    } catch(error) { window.alert(error instanceof Error?error.message:"Не удалось сохранить SVG в библиотеку."); }
  }
  function exportPng() {
    if (!svg.current) return;
    const copy = svg.current.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.querySelectorAll(".vector-selection,.vector-node,.vector-handle").forEach(el => el.remove());
    const xml = new XMLSerializer().serializeToString(copy);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas"); canvas.width = WIDTH; canvas.height = HEIGHT;
      const ctx = canvas.getContext("2d"); if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(async blob => { if (!blob) { setSaveStatus("Не удалось подготовить PNG"); return; } try { const result=await saveFileAs(blob,(projectTitle||"unioffice-vector")+".png"); setSaveStatus(result==="cancelled"?"Экспорт PNG отменён":"PNG экспортирован"); } catch { setSaveStatus("Не удалось экспортировать PNG"); } }, "image/png");
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }
  function updateNode(id: number, index: number, point: Point) {
    setShapes(items => items.map(shape => shape.id === id
      ? { ...shape, points: shape.points?.map((p, i) => i === index ? point : p) } : shape));
  }
  function updateNodeHandle(id: number, index: number, handle: "in" | "out", point: Point) {
    setShapes(items => items.map(shape => {
      if (shape.id !== id || !shape.points?.[index]) return shape;
      const anchor = shape.points[index];
      const oppositeKey = handle === "in" ? "handleOut" : "handleIn";
      const opposite = anchor[oppositeKey];
      const patch: Partial<Point> = { [handle === "in" ? "handleIn" : "handleOut"]: point };
      if (anchor.smooth && opposite) {
        const dx = point.x - anchor.x, dy = point.y - anchor.y;
        const length = Math.hypot(dx, dy) || 1;
        const oppositeLength = Math.hypot(opposite.x - anchor.x, opposite.y - anchor.y);
        patch[oppositeKey] = { x: anchor.x - dx / length * oppositeLength, y: anchor.y - dy / length * oppositeLength };
      }
      const points = shape.points.map((item, i) => i === index ? { ...item, ...patch } : item);
      return { ...shape, points };
    }));
  }
  function addPathNode() {
    if (selected === null) return;
    const shape = shapes.find(item => item.id === selected);
    if (!shape || (shape.kind !== "freehand" && shape.kind !== "curve") || (shape.points?.length || 0) < 2) return;
    const pts = shape.points!;
    if (shape.kind === "curve" && !shape.curveNodes && pts.length >= 4) {
      const p0 = pts[0], p1 = pts[1], p2 = pts[2], p3 = pts[3];
      const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const p01 = midpoint(p0, p1), p12 = midpoint(p1, p2), p23 = midpoint(p2, p3);
      const p012 = midpoint(p01, p12), p123 = midpoint(p12, p23), anchor = midpoint(p012, p123);
      const start: Point = { ...p0, smooth: true, handleOut: p01 };
      const inserted: Point = { ...anchor, smooth: true, handleIn: p012, handleOut: p123 };
      const end: Point = { ...p3, smooth: true, handleIn: p23 };
      updateSelected({ points: [start, inserted, end], curveNodes: true });
      setSelectedNode({ id: shape.id, index: 1 });
      return;
    }
    if (shape.kind === "curve" && shape.curveNodes) {
      let bestIndex = selectedNode?.id === shape.id
        ? (shape.closed ? selectedNode.index % pts.length : Math.min(selectedNode.index, pts.length - 2))
        : 0;
      if (selectedNode?.id !== shape.id) {
        let bestDistance = -1;
        const segmentCount = shape.closed ? pts.length : pts.length - 1;
        for (let i = 0; i < segmentCount; i++) {
          const next = (i + 1) % pts.length;
          const distance = Math.hypot(pts[next].x - pts[i].x, pts[next].y - pts[i].y);
          if (distance > bestDistance) { bestDistance = distance; bestIndex = i; }
        }
      }
      const next = (bestIndex + 1) % pts.length;
      const first = pts[bestIndex], second = pts[next];
      const p0 = first, p1 = first.handleOut || first, p2 = second.handleIn || second, p3 = second;
      const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const p01 = midpoint(p0, p1), p12 = midpoint(p1, p2), p23 = midpoint(p2, p3);
      const p012 = midpoint(p01, p12), p123 = midpoint(p12, p23), anchor = midpoint(p012, p123);
      const updated = pts.map((point, index) => index === bestIndex ? { ...point, smooth: true, handleOut: p01 } : index === next ? { ...point, smooth: true, handleIn: p23 } : point);
      const inserted: Point = { ...anchor, smooth: true, handleIn: p012, handleOut: p123 };
      const index = bestIndex + 1;
      updated.splice(index, 0, inserted);
      updateSelected({ points: updated });
      setSelectedNode({ id: shape.id, index });
      return;
    }
    let bestIndex = selectedNode?.id === shape.id
      ? Math.min(selectedNode.index, pts.length - 2)
      : 0;
    if (selectedNode?.id !== shape.id) {
      let bestDistance = -1;
      for (let i = 0; i < pts.length - 1; i++) {
        const distance = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        if (distance > bestDistance) { bestDistance = distance; bestIndex = i; }
      }
    }
    const first = pts[bestIndex], second = pts[bestIndex + 1];
    const midpoint = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
    const index = bestIndex + 1;
    updateSelected({ points: [...pts.slice(0, index), midpoint, ...pts.slice(index)] });
    setSelectedNode({ id: shape.id, index });
  }
  function deletePathNode() {
    if (!selectedNode || selectedNode.id !== selected) return;
    const shape = shapes.find(item => item.id === selected);
    const minimumNodes = shape?.closed ? 3 : shape?.kind === "curve" && !shape.curveNodes ? 4 : 2;
    if (!shape || (shape.kind !== "freehand" && shape.kind !== "curve") || (shape.points?.length || 0) <= minimumNodes) return;
    updateSelected({ points: shape.points!.filter((_, index) => index !== selectedNode.index) });
    setSelectedNode(null);
  }

  function setNodeMode(index: number, mode: "corner" | "smooth") {
    if (selected === null) return;
    const shape = shapes.find(item => item.id === selected);
    if (!shape?.points || index < 0 || index >= shape.points.length) return;
    const pts = shape.points.map(point => ({ ...point }));
    const current = pts[index];
    if (mode === "smooth") {
      const previous = pts[Math.max(0, index - 1)];
      const next = pts[Math.min(pts.length - 1, index + 1)];
      const dx = next.x - previous.x;
      const dy = next.y - previous.y;
      const length = Math.hypot(dx, dy) || 1;
      const radius = Math.max(8, Math.min(48, length / 4));
      const tangent = { x: dx / length, y: dy / length };
      pts[index] = {
        ...current,
        smooth: true,
        handleIn: { x: current.x - tangent.x * radius, y: current.y - tangent.y * radius },
        handleOut: { x: current.x + tangent.x * radius, y: current.y + tangent.y * radius }
      };
    } else {
      const previous = pts[Math.max(0, index - 1)];
      const next = pts[Math.min(pts.length - 1, index + 1)];
      const dx = next.x - previous.x, dy = next.y - previous.y;
      const length = Math.hypot(dx, dy) || 1;
      const radius = Math.max(8, Math.min(48, length / 4));
      const tangent = { x: dx / length, y: dy / length };
      pts[index] = {
        ...current,
        smooth: false,
        handleIn: { x: current.x - tangent.x * radius, y: current.y - tangent.y * radius },
        handleOut: { x: current.x + tangent.x * radius, y: current.y + tangent.y * radius }
      };
    }
    updateSelected({ points: pts });
  }

  function pathData(shape: Shape) {
    const pts = shape.points || [];
    if (shape.kind === "curve" && shape.curveNodes) {
      if (!pts.length) return "";
      let path = `M ${pts[0].x} ${pts[0].y}`;
      const count = shape.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        const from = pts[i], to = pts[(i + 1) % pts.length];
        if (from.smooth || to.smooth || from.handleOut || to.handleIn) {
          const c1 = from.handleOut || from, c2 = to.handleIn || to;
          path += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}`;
        } else path += ` L ${to.x} ${to.y}`;
      }
      return path + (shape.closed ? " Z" : "");
    }
    if (shape.kind === "curve" && pts.length >= 4) {
      const start = pts[0], firstControl = start.smooth && start.handleOut ? start.handleOut : pts[1];
      const end = pts[3], secondControl = end.smooth && end.handleIn ? end.handleIn : pts[2];
      let path = `M ${start.x} ${start.y} C ${firstControl.x} ${firstControl.y}, ${secondControl.x} ${secondControl.y}, ${end.x} ${end.y}`;
      let previous = end;
      for (const point of pts.slice(4)) {
        if (previous.smooth || point.smooth || previous.handleOut || point.handleIn) {
          const c1 = previous.handleOut || previous, c2 = point.handleIn || point;
          path += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${point.x} ${point.y}`;
        } else path += ` L ${point.x} ${point.y}`;
        previous = point;
      }
      return path + (shape.closed ? " Z" : "");
    }
    return pts.map((point, index) => {
      if (index === 0) return `M ${point.x} ${point.y}`;
      const previous = pts[index - 1];
      if (previous.smooth || point.smooth) {
        const c1 = previous.handleOut || previous, c2 = point.handleIn || point;
        return `C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${point.x} ${point.y}`;
      }
      return `L ${point.x} ${point.y}`;
    }).join(" ") + (shape.closed ? " Z" : "");
  }
  function startFreehand(event: React.PointerEvent<SVGSVGElement>) {
    if (tool !== "freehand" || (event.target as Element).tagName !== "svg") return;
    const p = pointFromEvent(event), id = nextShapeId();
    drawing.current = id; setSelected(id);
    setShapes(items => [...items, { id, kind: "freehand", x: p.x, y: p.y, w: 0, h: 0, color, points: [p] }]);
    svg.current?.setPointerCapture(event.pointerId);
  }
  function moveCanvas(event: React.PointerEvent<SVGSVGElement>) {
    const p = pointFromEvent(event);
    if (nodeDrag.current) {
      if (nodeDrag.current.handle) updateNodeHandle(nodeDrag.current.id, nodeDrag.current.index, nodeDrag.current.handle, p);
      else updateNode(nodeDrag.current.id, nodeDrag.current.index, p);
      return;
    }
    if (drawing.current !== null) {
      setShapes(items => items.map(shape => shape.id === drawing.current
        ? { ...shape, points: [...(shape.points || []), p] } : shape));
      return;
    }
    if (drag.current) {
      const moving = shapes.find(shape => shape.id === drag.current!.id);
      const dx = p.x - drag.current!.dx - (moving?.x ?? 0);
      const dy = p.y - drag.current!.dy - (moving?.y ?? 0);
      const movingIds = drag.current.ids;
      setShapes(items => items.map(shape => movingIds.includes(shape.id)
        ? { ...shape, x: shape.x + dx, y: shape.y + dy, points: shape.points?.map(point => ({ x: point.x + dx, y: point.y + dy })) } : shape));
    }
  }
  function stopCanvas() { drawing.current = null; nodeDrag.current = null; drag.current = null; }
  // Selected-object inspector: geometry, duplication and stacking order.
  function updateSelected(patch: Partial<Shape>) {
    if (selected === null) return;
    setShapes(items => items.map(shape => shape.id === selected ? { ...shape, ...patch } : shape));
  }
  function updateSelection(patch: Partial<Shape>) {
    const ids = selectedTransformIds();
    if (!ids.size) return;
    setShapes(items => items.map(shape => ids.has(shape.id) ? { ...shape, ...patch } : shape));
  }
  function selectedTransformIds() {
    const initial = selectedIds.length > 1 ? selectedIds : selected === null ? [] : [selected];
    const groups = new Set(shapes.filter(shape => initial.includes(shape.id) && shape.groupId).map(shape => shape.groupId));
    return new Set(shapes.filter(shape => initial.includes(shape.id) || (shape.groupId && groups.has(shape.groupId))).map(shape => shape.id));
  }
  function applyExistingShapeTransform(shape: Shape, point: {x:number;y:number}) {
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    let x = point.x - cx;
    let y = point.y - cy;
    if (shape.flipX) x = -x;
    if (shape.flipY) y = -y;
    const angle = (shape.rotation || 0) * Math.PI / 180;
    return {
      x: cx + x * Math.cos(angle) - y * Math.sin(angle),
      y: cy + x * Math.sin(angle) + y * Math.cos(angle)
    };
  }
  function selectionBounds(targets: Shape[]) {
    const bounds = targets.map(shape => {
      const points = shape.points || [];
      const isPath = (shape.kind === "curve" || shape.kind === "freehand") && points.length > 0;
      if (isPath) {
        const geometry = points.flatMap(point => [point, ...(point.handleIn ? [point.handleIn] : []), ...(point.handleOut ? [point.handleOut] : [])]);
        return {
          left: Math.min(...geometry.map(point => point.x)),
          top: Math.min(...geometry.map(point => point.y)),
          right: Math.max(...geometry.map(point => point.x)),
          bottom: Math.max(...geometry.map(point => point.y))
        };
      }
      const cx = shape.x + shape.w / 2;
      const cy = shape.y + shape.h / 2;
      const angle = (shape.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const corners = [
        {x:shape.x,y:shape.y},{x:shape.x+shape.w,y:shape.y},
        {x:shape.x+shape.w,y:shape.y+shape.h},{x:shape.x,y:shape.y+shape.h}
      ].map(point => ({
        x:cx+(point.x-cx)*cos-(point.y-cy)*sin,
        y:cy+(point.x-cx)*sin+(point.y-cy)*cos
      }));
      return {
        left:Math.min(...corners.map(point=>point.x)),
        top:Math.min(...corners.map(point=>point.y)),
        right:Math.max(...corners.map(point=>point.x)),
        bottom:Math.max(...corners.map(point=>point.y))
      };
    });
    return {
      left: Math.min(...bounds.map(box => box.left)),
      top: Math.min(...bounds.map(box => box.top)),
      right: Math.max(...bounds.map(box => box.right)),
      bottom: Math.max(...bounds.map(box => box.bottom))
    };
  }
  function transformSelectionRotation(delta: number) {
    const ids = selectedTransformIds();
    const targets = shapes.filter(shape => ids.has(shape.id));
    if (!targets.length) return;
    const bounds = selectionBounds(targets);
    const cx = (bounds.left + bounds.right) / 2;
    const cy = (bounds.top + bounds.bottom) / 2;
    const radians = delta * Math.PI / 180;
    const rotatePoint = (point: {x:number;y:number}) => ({
      x: cx + (point.x - cx) * Math.cos(radians) - (point.y - cy) * Math.sin(radians),
      y: cy + (point.x - cx) * Math.sin(radians) + (point.y - cy) * Math.cos(radians)
    });
    setShapes(items => items.map(shape => {
      if (!ids.has(shape.id)) return shape;
      const isPath = (shape.kind === "curve" || shape.kind === "freehand") && !!shape.points?.length;
      if (isPath) return {
        ...shape,
        rotation: 0,
        flipX: false,
        flipY: false,
        points: shape.points!.map(point => ({
          ...point,
          ...rotatePoint(applyExistingShapeTransform(shape, point)),
          handleIn: point.handleIn ? rotatePoint(applyExistingShapeTransform(shape, point.handleIn)) : undefined,
          handleOut: point.handleOut ? rotatePoint(applyExistingShapeTransform(shape, point.handleOut)) : undefined
        }))
      };
      const center = rotatePoint({x:shape.x + shape.w / 2,y:shape.y + shape.h / 2});
      return {
        ...shape,
        x: center.x - shape.w / 2,
        y: center.y - shape.h / 2,
        rotation: Math.max(-360, Math.min(360, (shape.rotation || 0) + delta))
      };
    }));
  }
  function mirrorSelection(axis: "horizontal" | "vertical") {
    const ids = selectedTransformIds();
    const targets = shapes.filter(shape => ids.has(shape.id));
    if (!targets.length) return;
    const bounds = selectionBounds(targets);
    const center = axis === "horizontal"
      ? (bounds.left + bounds.right) / 2
      : (bounds.top + bounds.bottom) / 2;
    const mirrorPoint = (point: {x:number;y:number}) => axis === "horizontal"
      ? {x:2 * center - point.x,y:point.y}
      : {x:point.x,y:2 * center - point.y};
    setShapes(items => items.map(shape => {
      if (!ids.has(shape.id)) return shape;
      const isPath = (shape.kind === "curve" || shape.kind === "freehand") && !!shape.points?.length;
      if (isPath) return {
        ...shape,
        rotation: 0,
        flipX: false,
        flipY: false,
        points: shape.points!.map(point => ({
          ...point,
          ...mirrorPoint(applyExistingShapeTransform(shape, point)),
          handleIn: point.handleIn ? mirrorPoint(applyExistingShapeTransform(shape, point.handleIn)) : undefined,
          handleOut: point.handleOut ? mirrorPoint(applyExistingShapeTransform(shape, point.handleOut)) : undefined
        }))
      };
      const objectCenter = mirrorPoint({x:shape.x + shape.w / 2,y:shape.y + shape.h / 2});
      return {
        ...shape,
        x: objectCenter.x - shape.w / 2,
        y: objectCenter.y - shape.h / 2,
        rotation: -(shape.rotation || 0),
        ...(axis === "horizontal" ? {flipX: !shape.flipX} : {flipY: !shape.flipY})
      };
    }));
  }
  function scaleSelection(percent: number) {
    const ids = selectedTransformIds();
    const targets = shapes.filter(shape => ids.has(shape.id));
    if (!targets.length) return;
    const bounds = selectionBounds(targets);
    const centerX = (bounds.left + bounds.right) / 2;
    const centerY = (bounds.top + bounds.bottom) / 2;
    const factor = Math.max(0.1, Math.min(4, percent / 100));
    const scalePoint = (point: {x:number;y:number}) => ({
      x: centerX + (point.x - centerX) * factor,
      y: centerY + (point.y - centerY) * factor
    });
    setShapes(items => items.map(shape => {
      if (!ids.has(shape.id)) return shape;
      const position = scalePoint({x:shape.x,y:shape.y});
      return {
        ...shape,
        x: position.x,
        y: position.y,
        w: Math.max(1, shape.w * factor),
        h: Math.max(1, shape.h * factor),
        ...(shape.kind === "curve" || shape.kind === "freehand" ? {rotation:0,flipX:false,flipY:false} : {}),
        points: shape.points?.map(point => ({
          ...point,
          ...scalePoint((shape.kind === "curve" || shape.kind === "freehand") ? applyExistingShapeTransform(shape, point) : point),
          handleIn: point.handleIn ? scalePoint((shape.kind === "curve" || shape.kind === "freehand") ? applyExistingShapeTransform(shape, point.handleIn) : point.handleIn) : undefined,
          handleOut: point.handleOut ? scalePoint((shape.kind === "curve" || shape.kind === "freehand") ? applyExistingShapeTransform(shape, point.handleOut) : point.handleOut) : undefined
        })),
        strokeWidth: shape.strokeWidth === undefined ? undefined : Math.max(0.25, shape.strokeWidth * factor)
      };
    }));
  }
  function duplicateSelected() {
    const ids = Array.from(selectedTransformIds());
    const sources = shapes.filter(shape => ids.includes(shape.id));
    if (!sources.length) return;
    const idMap = new Map<number, number>();
    sources.forEach(shape => idMap.set(shape.id, nextShapeId()));
    const groupMap = new Map<number, number>();
    sources.forEach(shape => {
      if (shape.groupId && !groupMap.has(shape.groupId)) groupMap.set(shape.groupId, Date.now() + groupMap.size + 100);
    });
    const copies = sources.map(source => ({
      ...source,
      id: idMap.get(source.id)!,
      groupId: source.groupId ? groupMap.get(source.groupId) : undefined,
      x: source.x + 24,
      y: source.y + 24,
      points: source.points?.map(point => ({
        ...point,
        x: point.x + 24,
        y: point.y + 24,
        handleIn: point.handleIn ? {x:point.handleIn.x+24,y:point.handleIn.y+24} : undefined,
        handleOut: point.handleOut ? {x:point.handleOut.x+24,y:point.handleOut.y+24} : undefined
      }))
    }));
    setShapes(items => [...items, ...copies]);
    const copyIds = copies.map(shape => shape.id);
    setSelected(copyIds[0]);
    setSelectedIds(copyIds);
    setSelectedNode(null);
  }
  function moveLayer(direction: -1 | 1) {
    const ids = selectedTransformIds();
    if (!ids.size) return;
    setShapes(items => {
      const selectedItems = items.filter(shape => ids.has(shape.id));
      const otherItems = items.filter(shape => !ids.has(shape.id));
      const firstSelectedIndex = items.findIndex(shape => ids.has(shape.id));
      const precedingOthers = items.slice(0, firstSelectedIndex).filter(shape => !ids.has(shape.id)).length;
      const insertionIndex = Math.max(0, Math.min(otherItems.length,
        direction > 0 ? precedingOthers + 1 : precedingOthers - 1));
      return [
        ...otherItems.slice(0, insertionIndex),
        ...selectedItems,
        ...otherItems.slice(insertionIndex)
      ];
    });
  }
  function moveSelectionToExtreme(direction: "front" | "back") {
    const ids = selectedTransformIds();
    if (!ids.size) return;
    setShapes(items => {
      const selectedItems = items.filter(shape => ids.has(shape.id));
      const otherItems = items.filter(shape => !ids.has(shape.id));
      return direction === "front" ? [...otherItems, ...selectedItems] : [...selectedItems, ...otherItems];
    });
  }
  function alignSelected(mode: "left" | "center" | "right" | "top" | "middle" | "bottom") {
    const ids = selectedIds.length > 1 ? selectedIds : selected === null ? [] : [selected];
    const targets = shapes.filter(shape => ids.includes(shape.id));
    if (!targets.length) return;
    const getBounds = (shape: Shape) => {
      const pts = shape.points || [];
      if ((shape.kind === "curve" || shape.kind === "freehand") && pts.length) return {
        left: Math.min(...pts.map(point => point.x)), top: Math.min(...pts.map(point => point.y)),
        right: Math.max(...pts.map(point => point.x)), bottom: Math.max(...pts.map(point => point.y))
      };
      return { left: shape.x, top: shape.y, right: shape.x + shape.w, bottom: shape.y + shape.h };
    };
    const bounds = targets.map(shape => ({ shape, ...getBounds(shape) }));
    const groupLeft = Math.min(...bounds.map(item => item.left));
    const groupTop = Math.min(...bounds.map(item => item.top));
    const groupRight = Math.max(...bounds.map(item => item.right));
    const groupBottom = Math.max(...bounds.map(item => item.bottom));
    const groupWidth = groupRight - groupLeft, groupHeight = groupBottom - groupTop;
    setShapes(items => items.map(shape => {
      const item = bounds.find(entry => entry.shape.id === shape.id);
      if (!item) return shape;
      const dx = mode === "left" ? groupLeft - item.left
        : mode === "center" ? groupLeft + (groupWidth - (item.right - item.left)) / 2 - item.left
        : mode === "right" ? groupRight - item.right : 0;
      const dy = mode === "top" ? groupTop - item.top
        : mode === "middle" ? groupTop + (groupHeight - (item.bottom - item.top)) / 2 - item.top
        : mode === "bottom" ? groupBottom - item.bottom : 0;
      return { ...shape, x: shape.x + dx, y: shape.y + dy,
        points: shape.points?.map(point => ({ x: point.x + dx, y: point.y + dy })) };
    }));
  }

  function distributeSelected(axis: "horizontal" | "vertical") {
    const ids = selectedIds.length > 2 ? selectedIds : [];
    const targets = shapes.filter(shape => ids.includes(shape.id));
    if (targets.length < 3) return;
    const bounds = targets.map(shape => {
      const pts = shape.points || [];
      const path = (shape.kind === "curve" || shape.kind === "freehand") && pts.length > 0;
      const left = path ? Math.min(...pts.map(p => p.x)) : shape.x;
      const top = path ? Math.min(...pts.map(p => p.y)) : shape.y;
      const right = path ? Math.max(...pts.map(p => p.x)) : shape.x + shape.w;
      const bottom = path ? Math.max(...pts.map(p => p.y)) : shape.y + shape.h;
      return { shape, left, top, right, bottom };
    }).sort((a,b) => axis === "horizontal" ? a.left - b.left : a.top - b.top);
    const first = bounds[0], last = bounds[bounds.length - 1];
    const totalSize = axis === "horizontal" ? last.right - first.left : last.bottom - first.top;
    const occupied = bounds.reduce((sum,item) => sum + (axis === "horizontal" ? item.right-item.left : item.bottom-item.top),0);
    const gap = (totalSize - occupied) / (bounds.length - 1);
    let cursor = axis === "horizontal" ? first.left : first.top;
    const offsets = new Map<number,{dx:number;dy:number}>();
    for (const item of bounds) {
      const start = axis === "horizontal" ? item.left : item.top;
      const delta = cursor - start;
      offsets.set(item.shape.id, axis === "horizontal" ? {dx:delta,dy:0} : {dx:0,dy:delta});
      cursor += (axis === "horizontal" ? item.right-item.left : item.bottom-item.top) + gap;
    }
    setShapes(items => items.map(shape => {
      const offset = offsets.get(shape.id);
      if (!offset) return shape;
      return { ...shape, x: shape.x + offset.dx, y: shape.y + offset.dy,
        points: shape.points?.map(point => ({x:point.x+offset.dx,y:point.y+offset.dy})) };
    }));
  }

  function groupSelected() {
    if (selectedIds.length < 2) return;
    const groupId = Date.now();
    setShapes(items => items.map(shape => selectedIds.includes(shape.id) ? { ...shape, groupId } : shape));
  }
  function ungroupSelected() {
    const ids = new Set(selectedIds.length > 1 ? selectedIds : selected === null ? [] : [selected]);
    const groupIds = new Set(shapes.filter(shape => ids.has(shape.id) && shape.groupId).map(shape => shape.groupId!));
    if (!groupIds.size) return;
    setShapes(items => items.map(shape => groupIds.has(shape.groupId || -1) ? { ...shape, groupId: undefined } : shape));
  }

  function editSelectedText() {
    const shape = shapes.find(item => item.id === selected);
    if (!shape || shape.kind !== "text") return;
    const value = window.prompt("Текст объекта", shape.text || "");
    if (value !== null) updateSelected({ text: value });
  }


  const aiSelectedIds = selectedTransformIds();

  return <div className="tool-wrap">
    <AIAssistant module="vector" context={"Векторный проект: "+projectTitle+"\nОбъектов: "+shapes.length+"\nВыбранные объекты: "+shapes.filter(s=>aiSelectedIds.has(s.id)).map(s=>s.kind+(s.text?": "+s.text:"")).join("; ")} onApply={action=>{
      if(action.type==="add_text_object"&&typeof action.text==="string"){
        const id=Math.max(Date.now(),...shapes.map(shape=>shape.id+1));
        setShapes(current=>[...current,{id,kind:"text",x:80,y:80,w:300,h:70,color,fillColor:"transparent",fillEnabled:false,strokeEnabled:false,text:action.text!,opacity:1,strokeWidth:1}]);
        setSelected(id);setSelectedIds([id]);return;
      }
      if(action.type==="add_vector_shape"&&action.kind){
        const id=Math.max(Date.now(),...shapes.map(shape=>shape.id+1));
        const kind=action.kind;
        setShapes(current=>[...current,{id,kind,x:action.x??80,y:action.y??80,w:action.w??180,h:action.h??100,color:action.color||color,fillColor:action.color||color,strokeColor:action.color||color,fillEnabled:kind!=="line",strokeEnabled:true,text:kind==="text"?(action.text||"Надпись"):undefined,opacity:1,strokeWidth:2}]);
        setSelected(id);setSelectedIds([id]);return;
      }
      if(action.type==="set_vector_style"){
        const patch:Partial<Shape>={};
        if(action.fillColor!==undefined)patch.fillColor=action.fillColor;
        if(action.strokeColor!==undefined)patch.strokeColor=action.strokeColor;
        if(action.strokeWidth!==undefined)patch.strokeWidth=action.strokeWidth;
        if(action.opacity!==undefined)patch.opacity=action.opacity;
        if(action.fillEnabled!==undefined)patch.fillEnabled=action.fillEnabled;
        if(action.strokeEnabled!==undefined)patch.strokeEnabled=action.strokeEnabled;
        updateSelection(patch);
      }
    }}/>
    <div className="toolbar-line">
      <select className="tool-select" value={tool} onChange={e => setTool(e.target.value as Shape["kind"])}>
        <option value="rect">Прямоугольник</option><option value="ellipse">Эллипс</option>
        <option value="line">Линия</option><option value="text">Текст</option>
        <option value="curve">Кривая Безье</option><option value="freehand">Свободное перо</option>
      </select>
      <input aria-label="Цвет" type="color" value={color} onChange={e => setColor(e.target.value)} />
      <input aria-label="Название проекта" className="tool-input" value={projectTitle} onChange={e => setProjectTitle(e.target.value)} />
      <button className="tool-btn" onClick={undo} disabled={historyIndex.current <= 0} title={`Шаг истории ${historyVersion}`}>Отменить</button>
      <button className="tool-btn" onClick={redo} disabled={historyIndex.current >= history.current.length - 1} title={`Шаг истории ${historyVersion}`}>Повторить</button>
      <button className="tool-btn" onClick={() => distributeSelected("horizontal")} disabled={selectedIds.length < 3}>Распределить по горизонтали</button>
      <button className="tool-btn" onClick={() => distributeSelected("vertical")} disabled={selectedIds.length < 3}>Распределить по вертикали</button>
      <button className="tool-btn" onClick={groupSelected} disabled={selectedIds.length < 2}>Сгруппировать</button>
      <button className="tool-btn" onClick={ungroupSelected} disabled={!shapes.some(shape => (selectedIds.length > 1 ? selectedIds : selected === null ? [] : [selected]).includes(shape.id) && !!shape.groupId)}>Разгруппировать</button>
      <span className="tool-hint">Горячие клавиши: Ctrl+G — группа, Ctrl+Shift+G — разгруппировать</span>
      <button className="tool-btn" onClick={()=>void saveCurrentProject()}>Сохранить</button>
      <button className="tool-btn" onClick={()=>void saveProject()}>Сохранить как…</button><button className="tool-btn" onClick={()=>void saveInterchangeToLibrary()}>Пакет UniOffice</button>
      <button className="tool-btn" onClick={() => projectInput.current?.click()}>Открыть проект</button>
      <input ref={projectInput} hidden type="file" accept=".json,application/json" onChange={e => { const file=e.target.files?.[0]; if(file) openProject(file); e.currentTarget.value=""; }} />
      <input hidden type="file" accept=".svg,image/svg+xml" onChange={e => { const file=e.target.files?.[0]; if(file) importSvg(file); e.currentTarget.value=""; }} id="univector-svg-import" />
      <span className="tool-hint">{saveStatus}</span>
      <button className="tool-btn primary" onClick={add} disabled={tool === "freehand"}>Добавить объект</button>
      <button className="tool-btn" onClick={() => document.getElementById("univector-svg-import")?.click()}>Импорт SVG</button>
      <button className="tool-btn" onClick={exportSvg} disabled={!shapes.length}>Экспорт SVG</button>
      <button className="tool-btn" onClick={saveSvgToLibrary} disabled={!shapes.length}>В общую библиотеку</button>
      <button className="tool-btn" onClick={exportPng} disabled={!shapes.length}>Экспорт PNG</button>
      <button className="tool-btn" onClick={() => { setShapes([]); setSelected(null); }}>Очистить</button>
    </div>
    <div className="vector-stage">
      <svg ref={svg} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Векторный холст"
        onPointerDown={startFreehand} onPointerMove={moveCanvas} onPointerUp={stopCanvas} onPointerCancel={stopCanvas}>
        <defs>{shapes.filter(shape => shape.clipPolygon && shape.clipPolygon.length >= 3).map(shape => <clipPath key={`clip-${shape.id}`} id={`vector-clip-${shape.id}`} clipPathUnits="objectBoundingBox"><polygon points={shape.clipPolygon!.map(point=>`${point.x},${point.y}`).join(" ")} /></clipPath>)}{shapes.filter(shape => shape.gradientStart && shape.gradientEnd).map(shape => { const angle=(shape.gradientAngle??45)*Math.PI/180; const dx=Math.cos(angle)*50, dy=Math.sin(angle)*50; return shape.gradientType === "radial" ? <radialGradient key={shape.id} id={`vector-gradient-${shape.id}`} cx={`${shape.gradientCenterX??50}%`} cy={`${shape.gradientCenterY??50}%`} r={`${shape.gradientRadius??70}%`}>{(shape.gradientStops?.length?shape.gradientStops:[{offset:0,color:shape.gradientStart||"#5266dc"},{offset:100,color:shape.gradientEnd||"#ffffff"}]).map((stop,index)=><stop key={index} offset={`${stop.offset}%`} stopColor={stop.color} stopOpacity={stop.opacity??1}/>)}</radialGradient> : <linearGradient key={shape.id} id={`vector-gradient-${shape.id}`} x1={`${50-dx}%`} y1={`${50-dy}%`} x2={`${50+dx}%`} y2={`${50+dy}%`}>{(shape.gradientStops?.length?shape.gradientStops:[{offset:0,color:shape.gradientStart||"#5266dc"},{offset:100,color:shape.gradientEnd||"#ffffff"}]).map((stop,index)=><stop key={index} offset={`${stop.offset}%`} stopColor={stop.color} stopOpacity={stop.opacity??1}/>)}</linearGradient>; })}</defs>
        <rect width={WIDTH} height={HEIGHT} fill="#fff" />
        {shapes.map(shape => {
          const isPath = shape.kind === "line" || shape.kind === "curve" || shape.kind === "freehand";
          const common = { fill: (!isPath || ((shape.kind === "freehand" || shape.kind === "curve") && shape.closed)) && shape.fillEnabled !== false ? (shape.gradientStart && shape.gradientEnd ? `url(#vector-gradient-${shape.id})` : (shape.fillColor || shape.color)) : "none",
            stroke: shape.strokeEnabled === false ? "none" : (shape.strokeColor || shape.color), strokeWidth: shape.strokeWidth ?? 3, strokeDasharray: shape.strokeDash === "dashed" ? "12 8" : shape.strokeDash === "dotted" ? "2 7" : undefined, opacity: shape.opacity ?? .95, strokeLinecap: shape.lineCap || "round", strokeLinejoin: shape.lineJoin || "round" };
          return <g key={shape.id} clipPath={shape.clipPolygon?.length ? `url(#vector-clip-${shape.id})` : undefined} transform={`translate(${shape.x+shape.w/2} ${shape.y+shape.h/2}) rotate(${shape.rotation||0}) skewX(${shape.skewX||0}) skewY(${shape.skewY||0}) scale(${shape.flipX?-1:1} ${shape.flipY?-1:1}) translate(${-shape.x-shape.w/2} ${-shape.y-shape.h/2})`} onPointerDown={event => {
            if ((event.target as Element).classList.contains("vector-node")) return;
            event.stopPropagation();
            let activeIds: number[];
            if (event.shiftKey) {
              activeIds = selectedIds.includes(shape.id)
                ? selectedIds.filter(id => id !== shape.id)
                : [...selectedIds, shape.id];
              setSelectedIds(activeIds);
              setSelected(shape.id);
            } else {
              activeIds = selectedIds.length > 1 && selectedIds.includes(shape.id)
                ? selectedIds
                : [shape.id];
              setSelected(shape.id);
              setSelectedIds(activeIds);
            }
            const p = pointFromEvent(event as unknown as React.PointerEvent<SVGSVGElement>);
            const selectedGroupIds = new Set(shapes
              .filter(item => activeIds.includes(item.id) && item.groupId)
              .map(item => item.groupId));
            const movingIds = shapes
              .filter(item => activeIds.includes(item.id) || (item.groupId && selectedGroupIds.has(item.groupId)))
              .map(item => item.id);
            drag.current = { id: shape.id, dx: p.x - shape.x, dy: p.y - shape.y, ids: movingIds };
          }} style={{ cursor: "move" }}>
            {shape.kind === "rect" ? <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} {...common} />
              : shape.kind === "ellipse" ? <ellipse cx={shape.x + shape.w/2} cy={shape.y + shape.h/2} rx={shape.w/2} ry={shape.h/2} {...common} />
              : shape.kind === "line" ? <line x1={shape.x} y1={shape.y} x2={shape.x + shape.w} y2={shape.y + shape.h} {...common} />
              : shape.kind === "text" ? <text x={shape.x} y={shape.y + (shape.fontSize || 30)} fontFamily={shape.fontFamily || "Arial"} fontSize={shape.fontSize || 30} fontWeight={shape.fontWeight || "normal"} fontStyle={shape.fontStyle || "normal"} textAnchor={shape.textAnchor || "start"} fill={shape.fillEnabled === false ? "none" : (shape.fillColor || shape.color)} stroke={shape.strokeEnabled === false ? "none" : (shape.strokeColor || shape.color)} strokeWidth={shape.strokeWidth ?? 0} strokeDasharray={shape.strokeDash === "dashed" ? "12 8" : shape.strokeDash === "dotted" ? "2 7" : undefined} strokeLinecap={shape.lineCap || "round"} strokeLinejoin={shape.lineJoin || "round"}>{(shape.text || "").split(/\r?\n/).map((line,index)=><tspan key={index} x={shape.x} dy={index===0?0:(shape.fontSize||30)*1.2}>{line}</tspan>)}</text>
               : shape.kind === "image" ? <image href={shape.src} x={shape.x} y={shape.y} width={shape.w} height={shape.h} preserveAspectRatio="xMidYMid meet" />
               : <path d={pathData(shape)} fill={common.fill} stroke={shape.strokeEnabled === false ? "none" : (shape.strokeColor || shape.color)} strokeWidth={shape.strokeWidth ?? 4} opacity={shape.opacity ?? .95} strokeDasharray={shape.strokeDash === "dashed" ? "12 8" : shape.strokeDash === "dotted" ? "2 7" : undefined} strokeLinecap={shape.lineCap || "round"} strokeLinejoin={shape.lineJoin || "round"} />}
            {(selected === shape.id || selectedIds.includes(shape.id)) && <g className="vector-selection">
              {shape.points?.map((point, index) => (point.smooth || point.handleIn || point.handleOut) ? <g key={`handles-${index}`}>
                {point.handleIn && <><line x1={point.x} y1={point.y} x2={point.handleIn.x} y2={point.handleIn.y} stroke="#16a34a" strokeDasharray="3 3"/><circle className="vector-handle" cx={point.handleIn.x} cy={point.handleIn.y} r="5" fill="#fff" stroke="#16a34a" strokeWidth="2" style={{cursor:"crosshair"}} onPointerDown={event=>{event.stopPropagation();setSelected(shape.id);setSelectedNode({id:shape.id,index});nodeDrag.current={id:shape.id,index,handle:"in"};svg.current?.setPointerCapture(event.pointerId);}}/></>}
                {point.handleOut && <><line x1={point.x} y1={point.y} x2={point.handleOut.x} y2={point.handleOut.y} stroke="#16a34a" strokeDasharray="3 3"/><circle className="vector-handle" cx={point.handleOut.x} cy={point.handleOut.y} r="5" fill="#fff" stroke="#16a34a" strokeWidth="2" style={{cursor:"crosshair"}} onPointerDown={event=>{event.stopPropagation();setSelected(shape.id);setSelectedNode({id:shape.id,index});nodeDrag.current={id:shape.id,index,handle:"out"};svg.current?.setPointerCapture(event.pointerId);}}/></>}
              </g> : null)}
              {shape.kind !== "curve" && shape.kind !== "freehand" && <rect x={shape.x-5} y={shape.y-5} width={shape.w+10} height={shape.h+10} fill="none" stroke="#f59e0b" strokeDasharray="5 4" />}
              {(shape.kind === "curve" || shape.kind === "freehand") && shape.points?.map((p, index) => <g key={index}>
                {shape.kind === "curve" && (index === 1 || index === 2) && <line className="vector-handle" x1={shape.points![index === 1 ? 0 : 3].x} y1={shape.points![index === 1 ? 0 : 3].y} x2={p.x} y2={p.y} stroke="#9aa3b3" strokeDasharray="4 3" />}
                <circle className="vector-node" cx={p.x} cy={p.y} r={selectedNode?.id === shape.id && selectedNode.index === index ? 9 : (shape.kind === "curve" && (index === 0 || index === 3) ? 7 : 5)} fill={selectedNode?.id === shape.id && selectedNode.index === index ? "#f59e0b" : (shape.kind === "curve" && (index === 0 || index === 3) ? "#5266dc" : "#fff")} stroke="#263044" strokeWidth="2"
                  style={{cursor:"grab"}} onPointerDown={event => { event.stopPropagation(); setSelected(shape.id); setSelectedNode({id:shape.id,index}); nodeDrag.current = {id:shape.id,index}; svg.current?.setPointerCapture(event.pointerId); }} />
              </g>)}
            </g>}
          </g>;
        })}
      </svg>
    </div>
    <p className="tool-hint">Перетаскивайте фигуры. Для кривой Безье выберите её и перемещайте четыре узла: две опорные точки и две управляющие ручки. Свободное перо рисует линию движением пальца или мыши.</p>
    {selectedIds.length > 1 && <div className="toolbar-line">
      <strong className="tool-hint">Общие параметры выделения: {selectedIds.length} объектов</strong>
      <label className="tool-hint">Непрозрачность всех (%) <input className="tool-input" type="number" min="0" max="100" defaultValue={95} onChange={e=>updateSelection({opacity:Math.max(0,Math.min(100,Number(e.target.value)))/100})}/></label>
      <label className="tool-hint">Толщина обводки всех <input className="tool-input" type="number" min="1" max="100" defaultValue={3} onChange={e=>updateSelection({strokeWidth:Math.max(1,Math.min(100,Number(e.target.value)))})}/></label>
      <button className="tool-btn" onClick={()=>updateSelection({flipX:undefined})}>Сбросить отражение X</button>
      <button className="tool-btn" onClick={()=>updateSelection({flipY:undefined})}>Сбросить отражение Y</button>
      <button className="tool-btn" onClick={()=>mirrorSelection("horizontal")}>Отразить группу по горизонтали</button>
      <button className="tool-btn" onClick={()=>mirrorSelection("vertical")}>Отразить группу по вертикали</button>
      <button className="tool-btn" onClick={()=>transformSelectionRotation(-15)}>Повернуть все −15°</button>
      <button className="tool-btn" onClick={()=>transformSelectionRotation(15)}>Повернуть все +15°</button>
      <label className="tool-hint">Масштаб группы, % <input className="tool-input" type="number" min="10" max="400" step="5" value={scalePercent} onChange={e=>setScalePercent(Math.max(10,Math.min(400,Number(e.target.value)||10)))}/></label>
      <button className="tool-btn" onClick={()=>scaleSelection(scalePercent)}>Применить масштаб к выделению</button>
    </div>}
    {selected !== null && <div className="toolbar-line">
      <button className="tool-btn danger" onClick={() => { const ids = Array.from(selectedTransformIds()); setShapes(items => items.filter(shape => !ids.includes(shape.id))); setSelected(null); setSelectedIds([]); setSelectedNode(null); }}>Удалить выделенные ({selectedTransformIds().size})</button>
      <button className="tool-btn" onClick={() => updateSelection({color,fillColor:color,strokeColor:color})}>Применить цвет к выделению</button>
      <button className="tool-btn" onClick={duplicateSelected}>Дублировать</button>
      <button className="tool-btn" onClick={() => alignSelected("left")}>По левому краю</button>
      <button className="tool-btn" onClick={() => alignSelected("center")}>По центру X</button>
      <button className="tool-btn" onClick={() => alignSelected("right")}>По правому краю</button>
      <button className="tool-btn" onClick={() => alignSelected("top")}>По верху</button>
      <button className="tool-btn" onClick={() => alignSelected("middle")}>По центру Y</button>
      <button className="tool-btn" onClick={() => alignSelected("bottom")}>По низу</button>
      <label className="tool-hint">Цвет заливки <input type="color" value={shapes.find(shape => shape.id === selected)?.fillColor || shapes.find(shape => shape.id === selected)?.color || color} onChange={e => updateSelected({fillColor:e.target.value})}/></label>
      <label className="tool-hint">Тип градиента <select className="tool-select" value={shapes.find(shape=>shape.id===selected)?.gradientType||"linear"} onChange={e=>updateSelected({gradientType:e.target.value as Shape["gradientType"]})}><option value="linear">Линейный</option><option value="radial">Радиальный</option></select></label>
      <label className="tool-hint">Градиент: начало <input type="color" value={shapes.find(shape=>shape.id===selected)?.gradientStart||"#5266dc"} onChange={e=>updateSelected({gradientStart:e.target.value})}/></label>
      <label className="tool-hint">Градиент: конец <input type="color" value={shapes.find(shape=>shape.id===selected)?.gradientEnd||"#e879f9"} onChange={e=>updateSelected({gradientEnd:e.target.value})}/></label>
      {shapes.find(shape=>shape.id===selected)?.gradientType==="radial" ? <><label className="tool-hint">Центр X, % <input className="tool-input" type="number" min="0" max="100" value={shapes.find(shape=>shape.id===selected)?.gradientCenterX??50} onChange={e=>updateSelected({gradientCenterX:Math.max(0,Math.min(100,Number(e.target.value)))})}/></label><label className="tool-hint">Центр Y, % <input className="tool-input" type="number" min="0" max="100" value={shapes.find(shape=>shape.id===selected)?.gradientCenterY??50} onChange={e=>updateSelected({gradientCenterY:Math.max(0,Math.min(100,Number(e.target.value)))})}/></label><label className="tool-hint">Радиус, % <input className="tool-input" type="number" min="1" max="100" value={shapes.find(shape=>shape.id===selected)?.gradientRadius??70} onChange={e=>updateSelected({gradientRadius:Math.max(1,Math.min(100,Number(e.target.value)))})}/></label></> : <label className="tool-hint">Угол градиента, ° <input className="tool-input" type="number" min="0" max="360" value={shapes.find(shape=>shape.id===selected)?.gradientAngle??45} onChange={e=>updateSelected({gradientAngle:Math.max(0,Math.min(360,Number(e.target.value)))})}/></label>}
      <button className="tool-btn" onClick={()=>updateSelected({gradientStart:undefined,gradientEnd:undefined})}>Убрать градиент</button>
      {shapes.find(shape=>shape.id===selected)?.clipPolygon?.length ? <button className="tool-btn" onClick={()=>updateSelected({clipPolygon:undefined})}>Снять SVG-обрезку</button> : null}
      <label className="tool-hint"><input type="checkbox" checked={shapes.find(shape => shape.id === selected)?.fillEnabled !== false} onChange={e => updateSelected({fillEnabled:e.target.checked})}/> Заливка</label>
      <label className="tool-hint">Цвет обводки <input type="color" value={shapes.find(shape => shape.id === selected)?.strokeColor || shapes.find(shape => shape.id === selected)?.color || color} onChange={e => updateSelected({strokeColor:e.target.value})}/></label>
      <label className="tool-hint"><input type="checkbox" checked={shapes.find(shape => shape.id === selected)?.strokeEnabled !== false} onChange={e => updateSelected({strokeEnabled:e.target.checked})}/> Обводка</label>
      <label className="tool-hint">Непрозрачность <input className="tool-input" type="number" min="0" max="100" value={Math.round((shapes.find(shape => shape.id === selected)?.opacity ?? .95)*100)} onChange={e => updateSelected({opacity:Math.max(0,Math.min(100,Number(e.target.value)))/100})}/></label>
      <label className="tool-hint">Толщина линии <input className="tool-input" type="number" min="1" max="100" value={shapes.find(shape => shape.id === selected)?.strokeWidth ?? 3} onChange={e => updateSelected({strokeWidth:Math.max(1,Math.min(100,Number(e.target.value)))})}/></label>
      <label className="tool-hint">Стиль линии <select className="tool-select" value={shapes.find(shape => shape.id === selected)?.strokeDash || "solid"} onChange={e => updateSelected({strokeDash:e.target.value as Shape["strokeDash"]})}><option value="solid">Сплошная</option><option value="dashed">Штриховая</option><option value="dotted">Точечная</option></select></label>
      <label className="tool-hint">Окончание <select className="tool-select" value={shapes.find(shape => shape.id === selected)?.lineCap || "round"} onChange={e => updateSelected({lineCap:e.target.value as Shape["lineCap"]})}><option value="butt">Плоское</option><option value="round">Круглое</option><option value="square">Квадратное</option></select></label>
      <label className="tool-hint">Соединение <select className="tool-select" value={shapes.find(shape => shape.id === selected)?.lineJoin || "round"} onChange={e => updateSelected({lineJoin:e.target.value as Shape["lineJoin"]})}><option value="miter">Острое</option><option value="round">Скруглённое</option><option value="bevel">Скошенное</option></select></label>
      <button className="tool-btn" onClick={() => moveLayer(1)}>На слой вперёд</button>
      <button className="tool-btn" onClick={() => moveLayer(-1)}>На слой назад</button>
      <button className="tool-btn" onClick={() => moveSelectionToExtreme("front")}>На самый верх</button>
      <button className="tool-btn" onClick={() => moveSelectionToExtreme("back")}>На самый низ</button>
      {shapes.find(shape => shape.id === selected)?.kind === "text" && <button className="tool-btn" onClick={editSelectedText}>Изменить текст</button>}
      {shapes.find(shape => shape.id === selected)?.kind === "curve" && <button className="tool-btn" onClick={() => updateSelected({points:[...(shapes.find(shape => shape.id === selected)?.points || [])].reverse()})}>Развернуть кривую</button>}
      {(shapes.find(shape => shape.id === selected)?.kind === "freehand" || shapes.find(shape => shape.id === selected)?.kind === "curve") && <><button className="tool-btn" onClick={addPathNode}>Добавить узел</button><button className="tool-btn danger" onClick={deletePathNode} disabled={!selectedNode || selectedNode.id !== selected || (shapes.find(shape => shape.id === selected)?.points?.length || 0) <= (shapes.find(shape => shape.id === selected)?.closed ? 3 : shapes.find(shape => shape.id === selected)?.kind === "curve" && !shapes.find(shape => shape.id === selected)?.curveNodes ? 4 : 2)}>Удалить выбранный узел</button><button className="tool-btn" disabled={!selectedNode || selectedNode.id !== selected} onClick={()=>selectedNode&&setNodeMode(selectedNode.index,"corner")}>Угловой узел</button><button className="tool-btn" disabled={!selectedNode || selectedNode.id !== selected} onClick={()=>selectedNode&&setNodeMode(selectedNode.index,"smooth")}>Плавный узел</button><button className="tool-btn" onClick={()=>updateSelected({closed:!shapes.find(shape=>shape.id===selected)?.closed})}>{shapes.find(shape=>shape.id===selected)?.closed?"Открыть контур":"Замкнуть контур"}</button></>}
      <button className="tool-btn" onClick={() => { setSelected(null); setSelectedIds([]); }}>Снять выделение</button>
      <label className="tool-hint">X <input className="tool-input" type="number" value={Math.round(shapes.find(shape => shape.id === selected)?.x ?? 0)} onChange={e => updateSelected({x:Number(e.target.value)})}/></label>
      <label className="tool-hint">Y <input className="tool-input" type="number" value={Math.round(shapes.find(shape => shape.id === selected)?.y ?? 0)} onChange={e => updateSelected({y:Number(e.target.value)})}/></label>
      <label className="tool-hint">Ширина <input className="tool-input" type="number" min="1" value={Math.round(shapes.find(shape => shape.id === selected)?.w ?? 1)} onChange={e => updateSelected({w:Math.max(1,Number(e.target.value))})}/></label>
      <label className="tool-hint">Высота <input className="tool-input" type="number" min="1" value={Math.round(shapes.find(shape => shape.id === selected)?.h ?? 1)} onChange={e => updateSelected({h:Math.max(1,Number(e.target.value))})}/></label>
      <label className="tool-hint">Поворот (°) <input className="tool-input" type="number" min="-360" max="360" value={Math.round(shapes.find(shape => shape.id === selected)?.rotation||0)} onChange={e=>updateSelected({rotation:Math.max(-360,Math.min(360,Number(e.target.value)||0))})}/></label>
      <button className="tool-btn" onClick={()=>updateSelected({flipX:!shapes.find(shape=>shape.id===selected)?.flipX})}>Отразить по горизонтали</button>
      <button className="tool-btn" onClick={()=>updateSelected({flipY:!shapes.find(shape=>shape.id===selected)?.flipY})}>Отразить по вертикали</button>
    </div>}
  </div>;
}
