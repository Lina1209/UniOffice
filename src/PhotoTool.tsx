import { useEffect, useRef, useState } from "react";
import { loadLocalProject, saveLocalProject } from "./projectStorage";
import { saveFileAs } from "./fileActions";
import AIAssistant from "./AIAssistant";
import { consumeAssetForEditor } from "./assetHandoff";
import { saveBlobToSharedLibrary } from "./sharedAssetStorage";
import { saveInterchangePackageToLibrary } from "./interchange";
import { isValidPhotoImageSource } from "./photoProjectValidation";
import "./tools.css";

type Stroke = { id: string; points: { x: number; y: number }[]; color: string; size: number; mode: "brush" | "eraser"; opacity?: number; preset?: "soft" | "hard" | "marker" | "pencil"; layerId?: string; clip?: { x: number; y: number; width: number; height: number }; clipPolygon?: {x:number;y:number}[]; clipPolygonInverted?: boolean };

type Layer = {
  id: string;
  name: string;
  type: "image" | "text";
  src?: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  sourceWidth?: number;
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: "normal" | "bold";
  fontStyle?: "normal" | "italic";
  color?: string;
  opacity: number;
  blendMode?: GlobalCompositeOperation;
  maskRect?: { x:number; y:number; width:number; height:number };
  maskInverted?: boolean;
  maskPolygon?: { x:number; y:number }[];
  visible: boolean;
  locked?: boolean;
  groupId?: string;
};

function normalizeStrokes(input: any[], validLayerIds?: Set<string>): Stroke[] {
  return input.filter((stroke: any) =>
    stroke && typeof stroke.id === "string" &&
    (stroke.mode === "brush" || stroke.mode === "eraser") &&
    Array.isArray(stroke.points) && stroke.points.length <= 200000 &&
    stroke.points.every((point: any) => Number.isFinite(point.x) && Number.isFinite(point.y)) &&
    Number.isFinite(stroke.size) && stroke.size > 0 &&
    (!stroke.layerId || !validLayerIds || validLayerIds.has(stroke.layerId))
  ).map((stroke: any) => ({
    ...stroke,
    size: Math.max(0.1, Math.min(500, stroke.size)),
    opacity: Number.isFinite(stroke.opacity) ? Math.max(0.01, Math.min(1, stroke.opacity)) : 1,
    preset: ["soft", "hard", "marker", "pencil"].includes(stroke.preset) ? stroke.preset : "hard",
    points: stroke.points.map((point: any) => ({ x: point.x, y: point.y })),
    clipPolygon: Array.isArray(stroke.clipPolygon) && stroke.clipPolygon.length >= 3
      ? stroke.clipPolygon.filter((point: any) => Number.isFinite(point.x) && Number.isFinite(point.y)).map((point: any) => ({ x: point.x, y: point.y }))
      : undefined
  }));
}

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function PhotoTool() {
  const [layers, setLayers] = useState<Layer[]>([]);
  type PhotoHistorySnapshot = { layers: Layer[]; strokes: Stroke[]; brightness: number; contrast: number; saturate: number; gray: number; rotate: number };
  const layerUndo = useRef<PhotoHistorySnapshot[]>([]);
  const layerRedo = useRef<PhotoHistorySnapshot[]>([]);
  const previousDocument = useRef<PhotoHistorySnapshot | null>(null);
  const skipLayerHistory = useRef(false);
  const [historyVersion, refreshLayerHistory] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [gray, setGray] = useState(0);
  const [rotate, setRotate] = useState(0);
  const [tool, setTool] = useState<"brush" | "eraser" | "select" | "lasso" | "move" | "resize" | "object">("brush");
  const [brushColor, setBrushColor] = useState("#e53935");
  const [brushSize, setBrushSize] = useState(8);
  const [brushPreset, setBrushPreset] = useState<"soft" | "hard" | "marker" | "pencil">("hard");
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoStrokes, setRedoStrokes] = useState<Stroke[]>([]);
  const activeStroke = useRef<string | null>(null);
  const selectionStart = useRef<{ x: number; y: number } | null>(null);
  const moveStart = useRef<{ x: number; y: number; members: { layerId: string; x: number; y: number }[] } | null>(null);
  const resizeStart = useRef<{ x: number; y: number; width: number; height: number; fontSize: number; directionX?: number; directionY?: number; layerId: string; type: "image" | "text" } | null>(null);
  const [selection, setSelection] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [polygonSelection, setPolygonSelection] = useState<{x:number;y:number}[]>([]);
  const [polygonSelectionInverted, setPolygonSelectionInverted] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState("Проверка автосохранения…");

  const currentHistorySnapshot = (): PhotoHistorySnapshot => ({ layers, strokes, brightness, contrast, saturate, gray, rotate });

  function restoreHistorySnapshots(raw: unknown): PhotoHistorySnapshot[] {
    if (!Array.isArray(raw)) return [];
    return raw.slice(-10).flatMap((item: any) => {
      if (!item || !Array.isArray(item.layers) || !Array.isArray(item.strokes) ||
        !item.layers.every((layer: any) => layer && typeof layer.id === "string" &&
          (layer.type === "image" || layer.type === "text") && Number.isFinite(layer.x) &&
          Number.isFinite(layer.y) && Number.isFinite(layer.width) && typeof layer.visible === "boolean" &&
          (layer.type !== "image" || isValidPhotoImageSource(layer.src))) ||
        !item.layers.some((layer: any) => layer.type === "image")) return [];
      const ids = new Set<string>(item.layers.map((layer: any) => layer.id));
      return [{
        layers: item.layers as Layer[],
        strokes: normalizeStrokes(item.strokes, ids),
        brightness: Number.isFinite(item.brightness) ? item.brightness : 100,
        contrast: Number.isFinite(item.contrast) ? item.contrast : 100,
        saturate: Number.isFinite(item.saturate) ? item.saturate : 100,
        gray: Number.isFinite(item.gray) ? item.gray : 0,
        rotate: Number.isFinite(item.rotate) ? item.rotate : 0
      }];
    });
  }

  function pushDocumentHistory() {
    layerUndo.current = [...layerUndo.current.slice(-49), currentHistorySnapshot()];
    layerRedo.current = [];
    skipLayerHistory.current = true;
    refreshLayerHistory(value => value + 1);
  }

  useEffect(() => {
    const current = currentHistorySnapshot();
    if (skipLayerHistory.current) {
      skipLayerHistory.current = false;
      previousDocument.current = current;
      refreshLayerHistory(value => value + 1);
      return;
    }
    const previous = previousDocument.current;
    if (previous && (previous.layers !== layers || previous.strokes.length !== strokes.length ||
      previous.brightness !== brightness || previous.contrast !== contrast ||
      previous.saturate !== saturate || previous.gray !== gray || previous.rotate !== rotate)) {
      layerUndo.current = [...layerUndo.current.slice(-49), previous];
      layerRedo.current = [];
      refreshLayerHistory(value => value + 1);
    }
    previousDocument.current = current;
  }, [layers, brightness, contrast, saturate, gray, rotate]);

  function applyHistorySnapshot(snapshot: PhotoHistorySnapshot) {
    setLayers(snapshot.layers);
    setStrokes(snapshot.strokes);
    setRedoStrokes([]);
    setBrightness(snapshot.brightness);
    setContrast(snapshot.contrast);
    setSaturate(snapshot.saturate);
    setGray(snapshot.gray);
    setRotate(snapshot.rotate);
  }

  function undoLayerChange() {
    const previous = layerUndo.current.pop();
    if (!previous) return;
    layerRedo.current = [...layerRedo.current.slice(-49), currentHistorySnapshot()];
    skipLayerHistory.current = true;
    applyHistorySnapshot(previous);
    refreshLayerHistory(value => value + 1);
  }

  function redoLayerChange() {
    const next = layerRedo.current.pop();
    if (!next) return;
    layerUndo.current = [...layerUndo.current.slice(-49), currentHistorySnapshot()];
    skipLayerHistory.current = true;
    applyHistorySnapshot(next);
    refreshLayerHistory(value => value + 1);
  }

  const selected = layers.find(layer => layer.id === selectedId);
  const base = layers.find(layer => layer.type === "image");
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await loadLocalProject<any>("uniphoto:current");
        if (cancelled) return;
        if (saved?.format === "uniphoto-project-v1" && Array.isArray(saved.layers) && Array.isArray(saved.strokes) &&
            saved.layers.length > 0 && saved.layers.every((layer: any) => layer && typeof layer.id === "string" &&
              (layer.type === "image" || layer.type === "text") && Number.isFinite(layer.x) &&
              Number.isFinite(layer.y) && Number.isFinite(layer.width) && typeof layer.visible === "boolean" &&
              (layer.type !== "image" || isValidPhotoImageSource(layer.src)))) {
          const validIds = new Set<string>(saved.layers.map((layer: any) => layer.id));
          const safeStrokes = normalizeStrokes(saved.strokes, validIds);
          setLayers(saved.layers);
          setSelectedId(saved.layers[0].id);
          setSelectedLayerIds([saved.layers[0].id]);
          setStrokes(safeStrokes);
          setRedoStrokes(Array.isArray(saved.redoStrokes) ? normalizeStrokes(saved.redoStrokes, validIds) : []);
          layerUndo.current = restoreHistorySnapshots(saved.history?.undo);
          layerRedo.current = restoreHistorySnapshots(saved.history?.redo);
          refreshLayerHistory(value => value + 1);
          setSelection(saved.selection && ["x", "y", "width", "height"].every(k => Number.isFinite(saved.selection[k])) ? saved.selection : null);
          setPolygonSelection(Array.isArray(saved.polygonSelection) && saved.polygonSelection.length >= 3 && saved.polygonSelection.length <= 20000 && saved.polygonSelection.every((p: any) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? saved.polygonSelection : []);
          setPolygonSelectionInverted(saved.polygonSelectionInverted === true);
          const a = saved.adjustments || {};
          setBrightness(Number.isFinite(a.brightness) ? a.brightness : 100);
          setContrast(Number.isFinite(a.contrast) ? a.contrast : 100);
          setSaturate(Number.isFinite(a.saturate) ? a.saturate : 100);
          setGray(Number.isFinite(a.gray) ? a.gray : 0);
          setRotate(Number.isFinite(a.rotate) ? a.rotate : 0);
          setSaveStatus("Последний проект восстановлен");
        } else setSaveStatus("Новый проект");
      } catch { setSaveStatus("Автовосстановление недоступно"); }
      finally { if (!cancelled) setStorageReady(true); }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!storageReady || !layers.length) return;
    setSaveStatus("Сохранение…");
    const timer = window.setTimeout(() => {
      saveLocalProject("uniphoto:current", {
        format: "uniphoto-project-v1", savedAt: new Date().toISOString(), layers, strokes, redoStrokes,
        history: { undo: layerUndo.current.slice(-10), redo: layerRedo.current.slice(-10) },
        adjustments: { brightness, contrast, saturate, gray, rotate }, selection, polygonSelection, polygonSelectionInverted
      }).then(() => setSaveStatus("Автосохранено"))
        .catch(() => setSaveStatus("Не удалось автосохранить проект"));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [storageReady, layers, strokes, redoStrokes, brightness, contrast, saturate, gray, rotate, selection, polygonSelection, historyVersion]);


  function readImage(file: File, isBase: boolean) {
    const loadSource = (src: string) => {
      const image = new Image();
      image.onload = () => {
        const layer: Layer = {
          id: makeId(), name: file.name, type: "image", src,
          x: isBase ? 0 : Math.round((base?.width || image.width) * 0.1),
          y: isBase ? 0 : Math.round((base?.width || image.width) * 0.1),
          width: isBase ? image.width : Math.round((base?.width || image.width) * 0.45),
          height: image.height, sourceWidth: image.width, opacity: 1, visible: true
        };
        if (isBase || !base) {
          layer.x = 0; layer.y = 0; layer.width = image.width;
          setLayers([layer]);
        } else setLayers(current => [...current, layer]);
        setSelectedId(layer.id); setSelectedLayerIds([layer.id]);
      };
      image.onerror = () => window.alert("Не удалось открыть изображение. Проверьте формат файла.");
      image.src = src;
    };
    if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
      if (file.size > 20 * 1024 * 1024) { window.alert("SVG превышает 20 МБ."); return; }
      file.text().then(source => {
        const xml = new DOMParser().parseFromString(source, "image/svg+xml");
        const root = xml.documentElement;
        if (xml.querySelector("parsererror") || root.localName !== "svg") throw new Error("Некорректный SVG.");
        root.querySelectorAll("script,foreignObject,iframe,object,embed,audio,video,style").forEach(node => node.remove());
        Array.from([root, ...Array.from(root.querySelectorAll("*"))]).forEach(node => {
          Array.from(node.attributes).forEach(attribute => {
            const name = attribute.name.toLowerCase(), value = attribute.value.trim();
            if (name.startsWith("on")) { node.removeAttribute(attribute.name); return; }
            if ((name === "href" || name === "xlink:href") && value && !value.startsWith("#") && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(value)) node.removeAttribute(attribute.name);
            if (/url\(\s*(?!#)/i.test(value) || /javascript\s*:/i.test(value)) node.removeAttribute(attribute.name);
          });
        });
        const safeSvg = new XMLSerializer().serializeToString(root);
        const encoded = btoa(unescape(encodeURIComponent(safeSvg)));
        loadSource("data:image/svg+xml;base64," + encoded);
      }).catch(error => window.alert(error instanceof Error ? error.message : "Не удалось обработать SVG."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => loadSource(String(reader.result || ""));
    reader.onerror = () => window.alert("Не удалось прочитать изображение.");\n    reader.onabort = () => window.alert("Чтение изображения отменено.");
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    if (!storageReady) return;
    const consumePending = async () => {
      const file = await consumeAssetForEditor("photo");
      if (file) {
        if (/\.uniphoto\.json$/i.test(file.name)) loadProject(file);
        else readImage(file, !base);
      }
    };
    void consumePending();
    const onNavigate = (event: Event) => {
      if ((event as CustomEvent<{ target?: string }>).detail?.target === "photo") void consumePending();
    };
    window.addEventListener("unioffice:navigate-editor", onNavigate);
    return () => window.removeEventListener("unioffice:navigate-editor", onNavigate);
  }, [storageReady, base?.id]);

  function addText() {
    const text = window.prompt("Введите текст слоя:", "Новый текст");
    if (!text) return;
    const layer: Layer = {
      id: makeId(), name: text.slice(0, 24), type: "text", text,
      x: 30, y: 50, width: 500, fontSize: 42, color: "#ffffff",
      opacity: 1, visible: true
    };
    setLayers(current => [...current, layer]);
    setSelectedId(layer.id);
  }

  useEffect(() => {
    let cancelled = false;
    async function render() {
      const canvasEl = canvas.current;
      if (!canvasEl || !base?.src) return;
      const baseImage = new Image();
      baseImage.src = base.src;
      try { await baseImage.decode(); } catch { return; }
      if (cancelled) return;
      const swap = Math.abs(rotate) % 180 === 90;
      canvasEl.width = swap ? baseImage.height : baseImage.width;
      canvasEl.height = swap ? baseImage.width : baseImage.height;
      const finalCtx = canvasEl.getContext("2d");
      if (!finalCtx) return;
      const composite = document.createElement("canvas");
      composite.width = canvasEl.width; composite.height = canvasEl.height;
      const ctx = composite.getContext("2d");
      if (!ctx) return;
      const eraseLayer = (target: HTMLCanvasElement, layerId: string) => {
        const maskCtx = target.getContext("2d"); if (!maskCtx) return;
        for (const stroke of strokes) {
          if (stroke.mode !== "eraser" || stroke.layerId !== layerId || !stroke.points.length) continue;
          maskCtx.save();
          if (stroke.clip) { maskCtx.beginPath(); maskCtx.rect(stroke.clip.x, stroke.clip.y, stroke.clip.width, stroke.clip.height); maskCtx.clip(); }
          if (stroke.clipPolygon?.length && stroke.clipPolygon.length >= 3) { maskCtx.beginPath(); if (stroke.clipPolygonInverted) maskCtx.rect(0, 0, target.width, target.height); maskCtx.moveTo(stroke.clipPolygon[0].x,stroke.clipPolygon[0].y); for (const p of stroke.clipPolygon.slice(1)) maskCtx.lineTo(p.x,p.y); maskCtx.closePath(); maskCtx.clip(stroke.clipPolygonInverted ? "evenodd" : "nonzero"); }
          maskCtx.globalCompositeOperation = "destination-out"; maskCtx.lineWidth = stroke.size; maskCtx.lineCap = "round"; maskCtx.lineJoin = "round";
          if (stroke.points.length === 1) { maskCtx.beginPath(); maskCtx.arc(stroke.points[0].x, stroke.points[0].y, stroke.size / 2, 0, Math.PI * 2); maskCtx.fill(); }
          else { maskCtx.beginPath(); maskCtx.moveTo(stroke.points[0].x, stroke.points[0].y); for (const point of stroke.points.slice(1)) maskCtx.lineTo(point.x, point.y); maskCtx.stroke(); }
          maskCtx.restore();
        }
      };
      const baseCanvas = document.createElement("canvas"); baseCanvas.width = canvasEl.width; baseCanvas.height = canvasEl.height;
      const baseCtx = baseCanvas.getContext("2d"); if (!baseCtx) return;
      baseCtx.translate(canvasEl.width / 2, canvasEl.height / 2); baseCtx.rotate(rotate * Math.PI / 180); baseCtx.scale(base.flipX ? -1 : 1, base.flipY ? -1 : 1);
      baseCtx.filter = "brightness(" + brightness + "%) contrast(" + contrast + "%) saturate(" + saturate + "%) grayscale(" + gray + "%)";
      baseCtx.drawImage(baseImage, -baseImage.width / 2, -baseImage.height / 2); baseCtx.filter = "none";
      eraseLayer(baseCanvas, base.id); ctx.drawImage(baseCanvas, 0, 0);
      for (const layer of layers) {
        if (!layer.visible || layer.id === base.id) continue;
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        ctx.globalCompositeOperation = layer.blendMode || "source-over";
        if (layer.maskPolygon?.length && layer.maskPolygon.length >= 3) { ctx.beginPath(); if (layer.maskInverted) ctx.rect(0,0,canvasEl.width,canvasEl.height); layer.maskPolygon.forEach((point,index)=>{if(index===0)ctx.moveTo(point.x,point.y);else ctx.lineTo(point.x,point.y);}); ctx.closePath(); ctx.clip(layer.maskInverted ? "evenodd" : "nonzero"); } else if (layer.maskRect) { ctx.beginPath(); if (layer.maskInverted) { ctx.rect(0,0,canvasEl.width,canvasEl.height); ctx.rect(layer.maskRect.x,layer.maskRect.y,layer.maskRect.width,layer.maskRect.height); ctx.clip("evenodd"); } else { ctx.rect(layer.maskRect.x,layer.maskRect.y,layer.maskRect.width,layer.maskRect.height); ctx.clip(); } }
        if (layer.type === "image" && layer.src) {
          const image = new Image();
          image.src = layer.src;
          try { await image.decode(); } catch { ctx.restore(); continue; }
          if (cancelled) return;
          const ratio = image.height / image.width;
          const layerCanvas = document.createElement("canvas"); layerCanvas.width = canvasEl.width; layerCanvas.height = canvasEl.height;
          const layerCtx = layerCanvas.getContext("2d");
          if (layerCtx) { const drawHeight = layer.width * ratio; layerCtx.save(); layerCtx.translate(layer.x + layer.width / 2, layer.y + drawHeight / 2); layerCtx.rotate((layer.rotation || 0) * Math.PI / 180); layerCtx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1); layerCtx.drawImage(image, -layer.width / 2, -drawHeight / 2, layer.width, drawHeight); layerCtx.restore(); eraseLayer(layerCanvas, layer.id); ctx.drawImage(layerCanvas, 0, 0); }
        } else if (layer.type === "text") {
          const textHeight = (layer.fontSize || 42) * 1.6;
          ctx.translate(layer.x + layer.width / 2, layer.y + textHeight / 2);
          ctx.rotate((layer.rotation || 0) * Math.PI / 180);
          ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
          ctx.font = `${layer.fontStyle === "italic" ? "italic " : ""}${layer.fontWeight === "bold" ? "700" : "600"} ${layer.fontSize || 42}px ${layer.fontFamily || "Arial"}, sans-serif`;
          ctx.fillStyle = layer.color || "#ffffff";
          ctx.textBaseline = "top";
          ctx.shadowColor = "rgba(0,0,0,.45)";
          ctx.shadowBlur = 3;
          ctx.fillText(layer.text || "", -layer.width / 2, -textHeight / 2, layer.width);
        }
        ctx.restore();
      }
      const drawStroke = (target: CanvasRenderingContext2D, stroke: Stroke, erase: boolean) => {
        if (!stroke.points.length || stroke.mode !== "brush") return;
        target.save();
        if (stroke.clip) { target.beginPath(); target.rect(stroke.clip.x, stroke.clip.y, stroke.clip.width, stroke.clip.height); target.clip(); }
        if (stroke.clipPolygon?.length && stroke.clipPolygon.length >= 3) { target.beginPath(); if (stroke.clipPolygonInverted) target.rect(0, 0, target.canvas.width, target.canvas.height); target.moveTo(stroke.clipPolygon[0].x,stroke.clipPolygon[0].y); for (const p of stroke.clipPolygon.slice(1)) target.lineTo(p.x,p.y); target.closePath(); target.clip(stroke.clipPolygonInverted ? "evenodd" : "nonzero"); }
        target.globalCompositeOperation = erase ? "destination-out" : "source-over";
        target.globalAlpha = erase ? 1 : Math.max(0.01, Math.min(1, stroke.opacity ?? 1));
        target.strokeStyle = stroke.color; target.fillStyle = stroke.color;
        target.lineWidth = stroke.preset === "pencil" ? Math.max(1, stroke.size * 0.65) : stroke.preset === "marker" ? stroke.size * 1.6 : stroke.size;
        target.lineCap = "round"; target.lineJoin = "round";
        if (!erase && stroke.preset === "soft") { target.shadowColor = stroke.color; target.shadowBlur = stroke.size * 0.75; }
        if (stroke.points.length === 1) { target.beginPath(); target.arc(stroke.points[0].x, stroke.points[0].y, stroke.size / 2, 0, Math.PI * 2); target.fill(); }
        else { target.beginPath(); target.moveTo(stroke.points[0].x, stroke.points[0].y); for (const point of stroke.points.slice(1)) target.lineTo(point.x, point.y); target.stroke(); }
        target.restore();
      };
      // Erasing is stored as a reversible alpha mask; source layers remain unchanged.
      finalCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      finalCtx.drawImage(composite, 0, 0);
      for (const stroke of strokes) if (stroke.mode === "brush") drawStroke(finalCtx, stroke, false);
    }
    void render();
    return () => { cancelled = true; };
  }, [layers, base?.id, brightness, contrast, saturate, gray, rotate, strokes, selection]);

  function updateSelected(patch: Partial<Layer>) {
    setLayers(current => current.map(layer => layer.id === selectedId ? { ...layer, ...patch } : layer));
  }

  function duplicateSelected() {
    if (!selected || selected.id === base?.id) return;
    const copy: Layer = { ...selected, id: makeId(), name: selected.name + " — копия", x: selected.x + 16, y: selected.y + 16, maskRect: selected.maskRect ? { ...selected.maskRect } : undefined, maskPolygon: selected.maskPolygon?.map(point => ({ ...point })) };
    setLayers(current => [...current, copy]);
    setSelectedId(copy.id);
  }

  useEffect(() => {
    function handleLayerKeys(event: KeyboardEvent) {
    if (event.key === "Escape" && (selection || polygonSelection.length)) {
      setSelection(null);
      setPolygonSelection([]);
      setPolygonSelectionInverted(false);
      return;
    }
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redoLayerChange(); else undoLayerChange();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redoLayerChange();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
        if (!selected || selected.id === base?.id) return;
        event.preventDefault();
        duplicateSelected();
      } else if ((event.key === "Delete" || event.key === "Backspace") && selected && selected.id !== base?.id && !selected.locked) {
        event.preventDefault();
        const removeIds = new Set(selectedLayerIds.length > 1 ? selectedLayerIds.filter(id => id !== base?.id && !layers.find(layer => layer.id === id)?.locked) : [selected.id]);
        setLayers(current => current.filter(layer => !removeIds.has(layer.id)));
        setSelectedId(base?.id || "");
        setSelectedLayerIds(base?.id ? [base.id] : []);
      } else if (selected && selected.id !== base?.id && !selected.locked && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        const movingIds = new Set(selectedLayerIds.length > 1 ? selectedLayerIds.filter(id => id !== base?.id && !layers.find(layer => layer.id === id)?.locked) : (selected.groupId ? layers.filter(layer => layer.groupId === selected.groupId && !layer.locked).map(layer => layer.id) : [selected.id]));
        setLayers(current => current.map(layer => movingIds.has(layer.id) ? { ...layer, x: Math.max(0, layer.x + dx), y: Math.max(0, layer.y + dy) } : layer));
      }
    }
    window.addEventListener("keydown", handleLayerKeys);
    return () => window.removeEventListener("keydown", handleLayerKeys);
  }, [selected, base?.id, selectedLayerIds, layers]);

  function renameSelectedLayer() {
    if (!selected || selected.id === base?.id || selected.locked) return;
    const name = window.prompt("Новое название слоя:", selected.name);
    if (name?.trim()) updateSelected({ name: name.trim().slice(0, 80) });
  }

  function groupSelectedLayers() {
    const ids = selectedLayerIds.filter(id => id !== base?.id);
    if (ids.length < 2 || ids.some(id => layers.find(layer => layer.id === id)?.locked)) return;
    const groupId = makeId();
    setLayers(current => current.map(layer => ids.includes(layer.id) ? { ...layer, groupId } : layer));
  }

  function ungroupSelectedLayers() {
    const groupIds = new Set(layers.filter(layer => selectedLayerIds.includes(layer.id)).map(layer => layer.groupId).filter(Boolean));
    if (!groupIds.size) return;
    setLayers(current => current.map(layer => layer.groupId && groupIds.has(layer.groupId) ? { ...layer, groupId: undefined } : layer));
  }

  function moveLayer(direction: -1 | 1) {
    setLayers(current => {
      const index = current.findIndex(layer => layer.id === selectedId);
      const target = index + direction;
      if (index < 1 || target < 1 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function alignSelectedLayers(mode: "left" | "top" | "centerX" | "centerY") {
    const ids = new Set(selectedLayerIds.filter(id => id !== base?.id));
    const targets = layers.filter(layer => ids.has(layer.id) && !layer.locked);
    if (targets.length < 2) return;
    const minX = Math.min(...targets.map(layer => layer.x));
    const minY = Math.min(...targets.map(layer => layer.y));
    const maxX = Math.max(...targets.map(layer => layer.x + layer.width));
    const maxY = Math.max(...targets.map(layer => layer.y + (layer.type === "text" ? (layer.fontSize || 42) * 1.6 : (layer.height || layer.width))));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    setLayers(current => current.map(layer => {
      if (!ids.has(layer.id) || layer.locked) return layer;
      const height = layer.type === "text" ? (layer.fontSize || 42) * 1.6 : (layer.height || layer.width);
      if (mode === "left") return { ...layer, x: minX };
      if (mode === "top") return { ...layer, y: minY };
      if (mode === "centerX") return { ...layer, x: centerX - layer.width / 2 };
      return { ...layer, y: centerY - height / 2 };
    }));
  }

  function distributeSelectedLayers(axis: "horizontal" | "vertical") {
    const ids = new Set(selectedLayerIds.filter(id => id !== base?.id));
    const targets = layers.filter(layer => ids.has(layer.id) && !layer.locked);
    if (targets.length < 3) return;
    const sizeOf = (layer: Layer) => axis === "horizontal"
      ? layer.width
      : (layer.type === "text" ? (layer.fontSize || 42) * 1.6 : (layer.height || layer.width));
    const positionOf = (layer: Layer) => axis === "horizontal" ? layer.x : layer.y;
    const ordered = [...targets].sort((a, b) => positionOf(a) - positionOf(b));
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const start = positionOf(first);
    const end = positionOf(last) + sizeOf(last);
    const occupied = ordered.reduce((sum, layer) => sum + sizeOf(layer), 0);
    const gap = (end - start - occupied) / (ordered.length - 1);
    let cursor = start;
    const positions = new Map<string, number>();
    for (const layer of ordered) {
      positions.set(layer.id, cursor);
      cursor += sizeOf(layer) + gap;
    }
    setLayers(current => current.map(layer => {
      const position = positions.get(layer.id);
      if (position === undefined) return layer;
      return axis === "horizontal" ? { ...layer, x: position } : { ...layer, y: position };
    }));
  }

  function canvasPoint(event: React.PointerEvent<HTMLElement>) {
    const rect = canvas.current?.getBoundingClientRect();
    const target = canvas.current;
    if (!rect || !target) return { x: 0, y: 0 };
    return { x: (event.clientX - rect.left) * (target.width / rect.width), y: (event.clientY - rect.top) * (target.height / rect.height) };
  }
  function startHandleResize(event: React.PointerEvent<HTMLElement>) {
    if (!selected || selected.id === base?.id || selected.locked) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = canvasPoint(event);
    const corner = event.currentTarget.className;
    resizeStart.current = { x: point.x, y: point.y, width: selected.width, height: selected.type === "text" ? (selected.fontSize || 42) * 1.6 : (selected.height || selected.width) * selected.width / (selected.sourceWidth || selected.width), fontSize: selected.fontSize || 42, directionX: corner.includes("nw") || corner.includes("sw") ? -1 : 1, directionY: corner.includes("nw") || corner.includes("ne") ? -1 : 1, layerId: selected.id, type: selected.type };
    activeStroke.current = "resize";
  }
  function startDrawing(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!base) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = canvasPoint(event);
    if (tool === "object") {
      const hit = [...layers].reverse().find(layer => {
        if (!layer.visible || layer.id === base.id) return false;
        const h = layer.type === "text" ? (layer.fontSize || 42) * 1.6 : (layer.height || layer.width) * layer.width / (layer.sourceWidth || layer.width);
        // Convert the pointer into the layer's unrotated local coordinate space.
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + h / 2;
        const angle = -(layer.rotation || 0) * Math.PI / 180;
        const dx = point.x - cx;
        const dy = point.y - cy;
        const localX = cx + dx * Math.cos(angle) - dy * Math.sin(angle);
        const localY = cy + dx * Math.sin(angle) + dy * Math.cos(angle);
        return localX >= layer.x && localX <= layer.x + layer.width && localY >= layer.y && localY <= layer.y + h;
      });
      if (hit) { setSelectedId(hit.id); if (event.shiftKey || event.ctrlKey || event.metaKey) setSelectedLayerIds(current => current.includes(hit.id) ? current.filter(id => id !== hit.id) : [...current, hit.id]); else setSelectedLayerIds([hit.id]); }
      return;
    }
    if (tool === "move") {
      if (!selected || selected.id === base.id || selected.locked) return;
      const multiIds = new Set(selectedLayerIds.length > 1 ? selectedLayerIds : []);
      const members = layers.filter(layer => (multiIds.size ? multiIds.has(layer.id) : (selected.groupId ? layer.groupId === selected.groupId : layer.id === selected.id)) && layer.id !== base.id && !layer.locked).map(layer => ({ layerId: layer.id, x: layer.x, y: layer.y }));
      moveStart.current = { x: point.x, y: point.y, members };
      activeStroke.current = "move";
      return;
    }
    if (tool === "resize") {
      if (!selected || selected.id === base.id || selected.locked) return;
      resizeStart.current = { x: point.x, y: point.y, width: selected.width, height: selected.type === "text" ? (selected.fontSize || 42) * 1.6 : (selected.height || selected.width) * selected.width / (selected.sourceWidth || selected.width), fontSize: selected.fontSize || 42, layerId: selected.id, type: selected.type };
      activeStroke.current = "resize";
      return;
    }
    if (tool === "eraser" && selected?.locked) return;
    if (tool === "select") { selectionStart.current = point; activeStroke.current = "selection"; setSelection({ x: point.x, y: point.y, width: 0, height: 0 }); setPolygonSelection([]); return; }
    if (tool === "lasso") { activeStroke.current = "lasso"; setPolygonSelection([point]); setPolygonSelectionInverted(false); setSelection(null); return; }
    const id = makeId(); activeStroke.current = id;
    pushDocumentHistory();
    setRedoStrokes([]);
    const strokeMode: "brush" | "eraser" = tool === "eraser" ? "eraser" : "brush";
    setStrokes(current => [...current, { id, points: [point], color: brushColor, size: brushSize, mode: strokeMode, opacity: brushOpacity / 100, preset: brushPreset, layerId: tool === "eraser" ? (selected?.type === "image" ? selected.id : base.id) : undefined, clip: selection ? { ...selection } : undefined, clipPolygon: polygonSelection.length >= 3 ? polygonSelection.map(p=>({...p})) : undefined, clipPolygonInverted: polygonSelectionInverted }]);
  }
  function continueDrawing(event: React.PointerEvent<HTMLElement>) {
    const id = activeStroke.current; if (!id) return; const point = canvasPoint(event);
    if (id === "move" && moveStart.current) {
      const start = moveStart.current;
      setLayers(current => current.map(layer => { const origin = start.members.find(member => member.layerId === layer.id); return origin ? { ...layer, x: Math.max(0, Math.round(origin.x + point.x - start.x)), y: Math.max(0, Math.round(origin.y + point.y - start.y)) } : layer; }));
      return;
    }
    if (id === "resize" && resizeStart.current) {
      const start = resizeStart.current;
      const deltaX = point.x - start.x;
      const deltaY = point.y - start.y;
      // Use the stronger proportional axis so diagonal gestures resize naturally
      // while preserving the original image aspect ratio.
      const scaleX = (start.width + deltaX * (start.directionX || 1)) / Math.max(1, start.width);
      const scaleY = (start.height + deltaY * (start.directionY || 1)) / Math.max(1, start.height);
      const scale = Math.max(0.05, Math.min(20, Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY));
      if (start.type === "image") setLayers(current => current.map(layer => layer.id === start.layerId ? { ...layer, width: Math.max(20, Math.round(start.width * scale)) } : layer));
      else setLayers(current => current.map(layer => layer.id === start.layerId ? { ...layer, fontSize: Math.max(12, Math.min(240, Math.round(start.fontSize * scale))) } : layer));
      return;
    }
    if (id === "selection" && selectionStart.current) { const start = selectionStart.current; setSelection({ x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) }); return; }
    if (id === "lasso") { setPolygonSelection(current => [...current, point]); return; }
    setStrokes(current => current.map(stroke => stroke.id === id ? { ...stroke, points: [...stroke.points, point] } : stroke));
  }
  function stopDrawing() { if (activeStroke.current === "lasso" && polygonSelection.length < 3) setPolygonSelection([]); activeStroke.current = null; selectionStart.current = null; moveStart.current = null; resizeStart.current = null; }

  async function saveCurrentProject() { try { await saveLocalProject("uniphoto:current", { format:"uniphoto-project-v1", savedAt:new Date().toISOString(), layers, strokes, history: { undo: layerUndo.current.slice(-10), redo: layerRedo.current.slice(-10) }, adjustments:{brightness,contrast,saturate,gray,rotate}, selection, polygonSelection, polygonSelectionInverted }); setSaveStatus("Сохранено"); } catch { setSaveStatus("Ошибка сохранения"); } }
  async function saveInterchangeToLibrary() { try { const project={format:"uniphoto-project-v1",savedAt:new Date().toISOString(),layers,strokes,redoStrokes,history:{undo:layerUndo.current.slice(-10),redo:layerRedo.current.slice(-10)},adjustments:{brightness,contrast,saturate,gray,rotate},selection,polygonSelection,polygonSelectionInverted}; const savedName=await saveInterchangePackageToLibrary("photo","Проект UniPhoto",project);setSaveStatus("Пакет сохранён: "+savedName); } catch(error){setSaveStatus(error instanceof Error?error.message:"Не удалось сохранить пакет UniOffice");} }
  async function saveProject() {
    const project = {
      format: "uniphoto-project-v1",
      savedAt: new Date().toISOString(),
      layers, strokes, redoStrokes,
      history: { undo: layerUndo.current.slice(-10), redo: layerRedo.current.slice(-10) },
      adjustments: { brightness, contrast, saturate, gray, rotate },
      selection, polygonSelection, polygonSelectionInverted
    };
    const blob = new Blob([JSON.stringify(project)], { type: "application/json" });
    try {
      const result = await saveFileAs(blob, "uniphoto-project.uniphoto.json");
      setSaveStatus(result === "cancelled" ? "Сохранение проекта отменено" : "Проект UniPhoto сохранён");
    } catch { setSaveStatus("Не удалось сохранить проект UniPhoto"); }
  }

  function loadProject(file: File) {
    if (file.size > 100 * 1024 * 1024) {
      window.alert("Файл проекта слишком большой. Максимальный размер — 100 МБ.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => window.alert("Не удалось прочитать файл проекта.");\n    reader.onabort = () => window.alert("Чтение файла проекта отменено.");
    reader.onload = () => {
      try {
        const project = JSON.parse(String(reader.result || ""));
        if (project?.format !== "uniphoto-project-v1" || !Array.isArray(project.layers) || !Array.isArray(project.strokes)) {
          throw new Error("Неподдерживаемый формат проекта.");
        }
        const validLayers = project.layers.every((layer: any) =>
          layer && typeof layer.id === "string" &&
          (layer.type === "image" || layer.type === "text") &&
          typeof layer.name === "string" &&
          (layer.type !== "image" || isValidPhotoImageSource(layer.src)) &&
          Number.isFinite(layer.x) && Number.isFinite(layer.y) &&
          Number.isFinite(layer.width) && Number.isFinite(layer.opacity) &&
          typeof layer.visible === "boolean"
        );
        const validStrokes = project.strokes.every((stroke: any) =>
          stroke && typeof stroke.id === "string" &&
          (stroke.mode === "brush" || stroke.mode === "eraser") &&
          Array.isArray(stroke.points) && stroke.points.length <= 200000 &&
          stroke.points.every((point: any) => Number.isFinite(point.x) && Number.isFinite(point.y)) &&
          Number.isFinite(stroke.size) && stroke.size > 0
        );
        if (!validLayers || !validStrokes || !project.layers.some((layer: any) => layer.type === "image")) {
          throw new Error("В проекте обнаружены повреждённые данные.");
        }
        const ids = new Set<string>(project.layers.map((layer: any) => layer.id));
        const safeStrokes = normalizeStrokes(project.strokes, ids);
        const nextLayers = project.layers as Layer[];
        setLayers(nextLayers);
        setSelectedId(nextLayers.find(layer => layer.type === "image")?.id || nextLayers[0].id);
        setStrokes(safeStrokes as Stroke[]);
        setRedoStrokes(Array.isArray(project.redoStrokes) ? normalizeStrokes(project.redoStrokes, ids) : []);
        layerUndo.current = restoreHistorySnapshots(project.history?.undo);
        layerRedo.current = restoreHistorySnapshots(project.history?.redo);
        refreshLayerHistory(value => value + 1);
        setSelection(project.selection && ["x", "y", "width", "height"].every(key => Number.isFinite(project.selection[key])) ? project.selection : null);
        setPolygonSelection(Array.isArray(project.polygonSelection) && project.polygonSelection.length >= 3 && project.polygonSelection.length <= 20000 && project.polygonSelection.every((p: any) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? project.polygonSelection : []);
        setPolygonSelectionInverted(project.polygonSelectionInverted === true);
        const a = project.adjustments || {};
        setBrightness(Number.isFinite(a.brightness) ? a.brightness : 100);
        setContrast(Number.isFinite(a.contrast) ? a.contrast : 100);
        setSaturate(Number.isFinite(a.saturate) ? a.saturate : 100);
        setGray(Number.isFinite(a.gray) ? a.gray : 0);
        setRotate(Number.isFinite(a.rotate) ? a.rotate : 0);
        setTool("brush");
        window.alert("Проект UniPhoto загружен.");
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Не удалось открыть проект.");
      }
    };
    reader.readAsText(file);
  }

  function cropToSelection() {
    const source = canvas.current;
    if (!source || !base || (!selection && polygonSelection.length < 3)) return;
    const points = polygonSelection.length >= 3 ? polygonSelection : null;
    const minX = points ? Math.min(...points.map(point => point.x)) : selection!.x;
    const minY = points ? Math.min(...points.map(point => point.y)) : selection!.y;
    const maxX = points ? Math.max(...points.map(point => point.x)) : selection!.x + selection!.width;
    const maxY = points ? Math.max(...points.map(point => point.y)) : selection!.y + selection!.height;
    const x = Math.max(0, Math.floor(minX)), y = Math.max(0, Math.floor(minY));
    const right = Math.min(source.width, Math.ceil(maxX)), bottom = Math.min(source.height, Math.ceil(maxY));
    const width = right - x, height = bottom - y;
    if (width < 2 || height < 2) { window.alert("Выделите область шириной и высотой не менее 2 пикселей."); return; }
    if (!window.confirm("Обрезать изображение по выделенной области? Слои и эффекты будут объединены в один слой.")) return;
    try {
      const output = document.createElement("canvas"); output.width = width; output.height = height;
      const context = output.getContext("2d"); if (!context) throw new Error("Canvas недоступен.");
      if (points) {
        context.beginPath();
        points.forEach((point, index) => { const px = point.x - x, py = point.y - y; if (index === 0) context.moveTo(px, py); else context.lineTo(px, py); });
        context.closePath(); context.clip();
      }
      context.drawImage(source, x, y, width, height, 0, 0, width, height);
      const cropped: Layer = { id: makeId(), name: points ? "Обрезанное лассо.png" : "Обрезанное изображение.png",
        type: "image", src: output.toDataURL("image/png"), x: 0, y: 0, width, height, sourceWidth: width, opacity: 1, visible: true };
      setLayers([cropped]); setSelectedId(cropped.id); setStrokes([]); setRedoStrokes([]);
      setSelection(null); setPolygonSelection([]); setPolygonSelectionInverted(false);
      setBrightness(100); setContrast(100); setSaturate(100); setGray(0); setRotate(0);
      setTool("brush"); setSaveStatus("Обрезанный проект сохранён автоматически");
    } catch { window.alert("Не удалось обрезать изображение. Попробуйте уменьшить размер выделения."); }
  }

  async function exportLayeredSvg(saveToLibrary = false) {
    if (!base) return;
    const esc=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    const width=Math.max(1,base.sourceWidth||base.width),height=Math.max(1,base.height||base.width);
    const content=layers.filter(layer=>layer.visible).map(layer=>{
      const layerHeight=layer.height||layer.width,cx=layer.x+layer.width/2,cy=layer.y+layerHeight/2;
      const transforms=[layer.rotation?"rotate("+layer.rotation+" "+cx+" "+cy+")":"",layer.flipX||layer.flipY?"translate("+(layer.flipX?2*cx:0)+" "+(layer.flipY?2*cy:0)+") scale("+(layer.flipX?-1:1)+" "+(layer.flipY?-1:1)+")":""].filter(Boolean).join(" ");
      const open="<g opacity=\""+Math.max(0,Math.min(1,layer.opacity))+"\""+(transforms?" transform=\""+transforms+"\"":"")+">";
      if(layer.type==="image"&&layer.src) return open+"<image href=\""+esc(layer.src)+"\" x=\""+layer.x+"\" y=\""+layer.y+"\" width=\""+layer.width+"\" height=\""+layerHeight+"\" preserveAspectRatio=\"none\"/></g>";
      if(layer.type==="text") return open+"<text x=\""+layer.x+"\" y=\""+(layer.y+(layer.fontSize||24))+"\" font-family=\""+esc(layer.fontFamily||"Arial,sans-serif")+"\" font-size=\""+(layer.fontSize||24)+"\" font-weight=\""+(layer.fontWeight||"normal")+"\" font-style=\""+(layer.fontStyle||"normal")+"\" fill=\""+esc(layer.color||"#111111")+"\">"+esc(layer.text||"")+"</text></g>";
      return "";
    }).join("");
    const svgText="<svg xmlns=\"http://www.w3.org/2000/svg\" width=\""+width+"\" height=\""+height+"\" viewBox=\"0 0 "+width+" "+height+"\">"+content+"</svg>";
    const blob=new Blob([svgText],{type:"image/svg+xml;charset=utf-8"});
    if(saveToLibrary) {
      try { await saveBlobToSharedLibrary(blob,"unioffice-photo-layers.svg"); setSaveStatus("Слои SVG добавлены в общую библиотеку"); }
      catch(error) { setSaveStatus(error instanceof Error?error.message:"Не удалось сохранить SVG в библиотеку."); }
    } else {
      try {
        const result = await saveFileAs(blob,"unioffice-photo-layers.svg");
        setSaveStatus(result === "cancelled" ? "Экспорт слоёв SVG отменён" : "Слои SVG экспортированы");
      } catch { setSaveStatus("Не удалось экспортировать слои SVG"); }
    }
  }
  async function saveCompositeToLibrary() {
    const source=canvas.current;
    if(!source||!base)return;
    try {
      const blob=await new Promise<Blob>((resolve,reject)=>source.toBlob(value=>value?resolve(value):reject(new Error("Не удалось подготовить изображение.")),"image/png"));
      await saveBlobToSharedLibrary(blob,((base.name||"unioffice-photo").replace(/[^a-zа-яё0-9-_]+/gi,"-"))+".png");
      setSaveStatus("Сводное изображение добавлено в общую библиотеку");
    } catch(error) { window.alert(error instanceof Error?error.message:"Не удалось сохранить изображение в библиотеку."); }
  }
  async function download(type: "image/png" | "image/jpeg") {
    const source = canvas.current;
    if (!source) return;
    try {
      const blob = await new Promise<Blob>((resolve,reject) => source.toBlob(value => value ? resolve(value) : reject(new Error("Не удалось подготовить изображение.")), type, 0.92));
      const result = await saveFileAs(blob, type === "image/png" ? "unioffice-composite.png" : "unioffice-composite.jpg");
      setSaveStatus(result === "cancelled" ? "Экспорт изображения отменён" : (type === "image/png" ? "PNG экспортирован" : "JPEG экспортирован"));
    } catch { setSaveStatus("Не удалось экспортировать изображение"); }
  }

  return <div className="tool-wrap">
    <AIAssistant module="photo" context={"Растровый проект. Основное изображение: "+(base?base.width+"×"+base.height:"не загружено")+"\nСлои: "+layers.map(l=>l.type+(l.text?": "+l.text:"")+" ("+l.name+")").join("; ")+"\nТекущая коррекция: яркость "+brightness+", контраст "+contrast+", насыщенность "+saturate+", ч/б "+gray} onApply={action=>{if(action.type==="add_text_layer"&&typeof action.text==="string"&&base){const id=makeId();setLayers(current=>[...current,{id,name:action.text!.slice(0,24),type:"text",text:action.text!,x:Math.round(base.width*.1),y:Math.round((base.height||1)*.1),width:Math.round(base.width*.8),height:80,fontSize:42,color:"#ffffff",opacity:1,visible:true}]);setSelectedId(id);}else if(action.type==="set_photo_adjustments"){if(Number.isFinite(action.brightness))setBrightness(Math.max(0,Math.min(200,action.brightness!)));if(Number.isFinite(action.contrast))setContrast(Math.max(0,Math.min(200,action.contrast!)));if(Number.isFinite(action.saturation))setSaturate(Math.max(0,Math.min(200,action.saturation!)));if(Number.isFinite(action.grayscale))setGray(Math.max(0,Math.min(200,action.grayscale!)));}}}/>
    <div className="toolbar-line">
      <label className="tool-btn primary">Открыть фото<input hidden type="file" accept="image/*" onChange={event => {
        const file = event.target.files?.[0]; if (file) readImage(file, true); event.currentTarget.value = "";
      }} /></label>
      <label className="tool-btn">Добавить изображение<input hidden type="file" accept="image/*" disabled={!base} onChange={event => {
        const file = event.target.files?.[0]; if (file) readImage(file, false); event.currentTarget.value = "";
      }} /></label>
      <button className="tool-btn" disabled={!base} onClick={addText}>＋ Текстовый слой</button>
      <button className="tool-btn" disabled={!selected || selected.id === base?.id} onClick={duplicateSelected}>Дублировать слой</button>
      <button className={tool === "brush" ? "tool-btn primary" : "tool-btn"} disabled={!base} onClick={() => setTool("brush")}>Кисть</button>
      <button className={tool === "eraser" ? "tool-btn primary" : "tool-btn"} disabled={!base || selected?.type === "text"} onClick={() => setTool("eraser")}>Ластик</button>
      <button className={tool === "select" ? "tool-btn primary" : "tool-btn"} disabled={!base} onClick={() => setTool("select")}>Прямоугольное выделение</button>
      <button className={tool === "lasso" ? "tool-btn primary" : "tool-btn"} disabled={!base} onClick={() => setTool("lasso")}>Лассо</button>
      <button className="tool-btn" disabled={polygonSelection.length < 3} onClick={() => setPolygonSelectionInverted(value => !value)}>{polygonSelectionInverted ? "Вернуть выделение" : "Инвертировать лассо"}</button>
      <button className={tool === "object" ? "tool-btn primary" : "tool-btn"} disabled={!base} onClick={() => setTool("object")}>Выбор объекта</button>
      <button className={tool === "move" ? "tool-btn primary" : "tool-btn"} disabled={!selected || selected.id === base?.id || selected.locked} onClick={() => setTool("move")}>Перемещение слоя</button>
      <button className={tool === "resize" ? "tool-btn primary" : "tool-btn"} disabled={!selected || selected.id === base?.id || selected.locked} onClick={() => setTool("resize")}>Изменить размер</button>
      <button className="tool-btn primary" disabled={!base || polygonSelectionInverted || (!selection && polygonSelection.length < 3) || (!!selection && (selection.width < 2 || selection.height < 2))} onClick={cropToSelection}>Обрезать по выделению</button>
      <button className="tool-btn" disabled={!selection && !polygonSelection.length} onClick={() => {setSelection(null);setPolygonSelection([]);setPolygonSelectionInverted(false);}}>Снять выделение</button>
      <button className="tool-btn" onClick={() => setRotate(value => value + 90)} disabled={!base}>Повернуть 90°</button>
      <button className="tool-btn" onClick={() => { setBrightness(100); setContrast(100); setSaturate(100); setGray(0); setRotate(0); }} disabled={!base}>Сбросить эффекты</button>
      <button className="tool-btn" disabled={!base} onClick={()=>void saveCurrentProject()}>Сохранить</button><button className="tool-btn" disabled={!base} onClick={()=>void saveProject()}>Сохранить как…</button><button className="tool-btn" onClick={()=>void saveInterchangeToLibrary()}>Пакет UniOffice</button>
      <span className="tool-hint" role="status">{saveStatus}</span>
      <label className="tool-btn">Открыть проект<input hidden type="file" accept="application/json,.json" onChange={event => {
        const file = event.target.files?.[0]; if (file) loadProject(file); event.currentTarget.value = "";
      }} /></label>
      <button className="tool-btn" disabled={!base} onClick={()=>exportLayeredSvg()}>Экспорт слоёв SVG</button>
      <button className="tool-btn" disabled={!base} onClick={()=>exportLayeredSvg(true)}>Слои SVG в библиотеку</button>
      <button className="tool-btn" disabled={!base} onClick={() => download("image/png")}>Скачать PNG</button>
      <button className="tool-btn" disabled={!base} onClick={saveCompositeToLibrary}>В общую библиотеку</button>
      <button className="tool-btn" disabled={!base} onClick={() => download("image/jpeg")}>Скачать JPEG</button>
    </div>
    {base ? <div className="photo-work photo-layer-work">
      <div className="photo-preview"><div className="photo-canvas-shell"><canvas ref={canvas} onPointerDown={startDrawing} onPointerMove={continueDrawing} onPointerUp={stopDrawing} onPointerCancel={stopDrawing} style={{ cursor: tool === "move" ? "move" : tool === "resize" ? "nwse-resize" : tool === "object" ? "pointer" : "crosshair", touchAction: "none" }} />{selected && selected.id !== base.id && selected.visible && <div className="photo-selection" style={{ left: (selected.x / (canvas.current?.width || 1) * 100) + "%", top: (selected.y / (canvas.current?.height || 1) * 100) + "%", width: (selected.width / (canvas.current?.width || 1) * 100) + "%", height: (((selected.type === "text" ? (selected.fontSize || 42) * 1.6 : (selected.height || selected.width) * selected.width / (selected.sourceWidth || selected.width))) / (canvas.current?.height || 1) * 100) + "%", transform: `rotate(${selected.rotation || 0}deg)`, transformOrigin: "center center" }} />}{selected && selected.id !== base.id && selected.visible && !selected.locked && tool === "resize" && <div className="photo-transform-handles" onPointerMove={continueDrawing} onPointerUp={stopDrawing} onPointerCancel={stopDrawing} style={{left:(selected.x/(canvas.current?.width||1)*100)+"%",top:(selected.y/(canvas.current?.height||1)*100)+"%",width:(selected.width/(canvas.current?.width||1)*100)+"%",height:(((selected.type==="text"?(selected.fontSize||42)*1.6:(selected.height||selected.width)*selected.width/(selected.sourceWidth||selected.width))/(canvas.current?.height||1))*100)+"%",transform:`rotate(${selected.rotation||0}deg)`,transformOrigin:"center center"}}><i className="handle-nw" onPointerDown={startHandleResize}/><i className="handle-ne" onPointerDown={startHandleResize}/><i className="handle-sw" onPointerDown={startHandleResize}/><i className="handle-se" onPointerDown={startHandleResize}/></div>}{selection && <div className="photo-selection" style={{ left: (selection.x / (canvas.current?.width || 1) * 100) + "%", top: (selection.y / (canvas.current?.height || 1) * 100) + "%", width: (selection.width / (canvas.current?.width || 1) * 100) + "%", height: (selection.height / (canvas.current?.height || 1) * 100) + "%" }} />}{polygonSelection.length>1&&<svg className="photo-lasso-overlay" viewBox={`0 0 ${canvas.current?.width||1} ${canvas.current?.height||1}`} preserveAspectRatio="none" style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}><polyline points={polygonSelection.map(p=>`${p.x},${p.y}`).join(" ")} fill="none" stroke="#00a8ff" strokeWidth="2" strokeDasharray="6 4"/></svg>}</div></div>
      <aside className="photo-side-panel">
        <section className="photo-adjust">
          <h4>Слои</h4>
          <p className="tool-hint">Выберите несколько слоёв с Shift или Ctrl/⌘, затем сгруппируйте. Перемещение одного участника перемещает всю группу.</p>
          <div className="toolbar-line">
            <button className="tool-btn" onClick={undoLayerChange} disabled={!layerUndo.current.length}>Отменить изменение</button>
            <button className="tool-btn" onClick={redoLayerChange} disabled={!layerRedo.current.length}>Повторить изменение</button>
          </div>
          <div className="photo-layer-list">
            {[...layers].reverse().map(layer => <div className={`photo-layer-row ${selectedLayerIds.includes(layer.id) ? "active" : ""}`} key={layer.id}>
              <button className="photo-layer-name" onClick={event => { if (event.shiftKey || event.ctrlKey || event.metaKey) { setSelectedLayerIds(current => current.includes(layer.id) ? current.filter(id => id !== layer.id) : [...current, layer.id]); setSelectedId(layer.id); } else { setSelectedId(layer.id); setSelectedLayerIds([layer.id]); } }} title={layer.name}>{layer.type === "text" ? "T" : "▧"} {layer.groupId ? "▣ " : ""}{layer.name}</button>
              <button className="photo-layer-icon" title={layer.locked ? "Разблокировать слой" : "Заблокировать слой"} onClick={() => setLayers(current => current.map(item => item.id === layer.id ? { ...item, locked: !item.locked } : item))}>{layer.locked ? "🔒" : "🔓"}</button>
              <button className="photo-layer-icon" title={layer.visible ? "Скрыть" : "Показать"} onClick={() => setLayers(current => current.map(item => item.id === layer.id ? { ...item, visible: !item.visible } : item))}>{layer.visible ? "◉" : "○"}</button>
              <button className="photo-layer-icon" title="Удалить слой" disabled={layer.id === base.id || layer.locked} onClick={() => { setLayers(current => current.filter(item => item.id !== layer.id)); if (selectedId === layer.id) setSelectedId(base.id); }}>×</button>
            </div>)}
          </div>
          <div className="toolbar-line">
            <button className="tool-btn" onClick={groupSelectedLayers} disabled={selectedLayerIds.filter(id => id !== base.id).length < 2}>Сгруппировать</button>
            <button className="tool-btn" onClick={renameSelectedLayer} disabled={!selected || selected.id === base.id || selected.locked}>Переименовать</button>
            <button className="tool-btn" onClick={ungroupSelectedLayers} disabled={!layers.some(layer => selectedLayerIds.includes(layer.id) && layer.groupId)}>Разгруппировать</button>
            <button className="tool-btn" onClick={() => alignSelectedLayers("left")} disabled={selectedLayerIds.filter(id => id !== base.id).length < 2}>По левому краю</button>
            <button className="tool-btn" onClick={() => alignSelectedLayers("top")} disabled={selectedLayerIds.filter(id => id !== base.id).length < 2}>По верхнему краю</button>
            <button className="tool-btn" onClick={() => alignSelectedLayers("centerX")} disabled={selectedLayerIds.filter(id => id !== base.id).length < 2}>По центру X</button>
            <button className="tool-btn" onClick={() => alignSelectedLayers("centerY")} disabled={selectedLayerIds.filter(id => id !== base.id).length < 2}>По центру Y</button>
            <button className="tool-btn" onClick={() => distributeSelectedLayers("horizontal")} disabled={selectedLayerIds.filter(id => id !== base.id && !layers.find(layer => layer.id === id)?.locked).length < 3}>Равные интервалы по горизонтали</button>
            <button className="tool-btn" onClick={() => distributeSelectedLayers("vertical")} disabled={selectedLayerIds.filter(id => id !== base.id && !layers.find(layer => layer.id === id)?.locked).length < 3}>Равные интервалы по вертикали</button>
            <button className="tool-btn" onClick={duplicateSelected} disabled={!selected || selected.id === base.id}>Дублировать</button>
            <button className="tool-btn" onClick={() => moveLayer(-1)} disabled={!selected || selected.id === base.id || selected.locked}>Ниже</button>
            <button className="tool-btn" onClick={() => moveLayer(1)} disabled={!selected || selected.id === base.id || selected.locked}>Выше</button>
          </div>
        </section>
        {selected && <section className="photo-adjust">
          <h4>Параметры слоя</h4>
          <label>Прозрачность <b>{Math.round(selected.opacity * 100)}%</b><input type="range" min="0" max="100" value={Math.round(selected.opacity * 100)} onChange={event => updateSelected({ opacity: Number(event.target.value) / 100 })} /></label>
          <label>Режим наложения<select className="tool-select" value={selected.blendMode||"source-over"} onChange={event=>updateSelected({blendMode:event.target.value as GlobalCompositeOperation})}><option value="source-over">Обычный</option><option value="multiply">Умножение</option><option value="screen">Экран</option><option value="overlay">Перекрытие</option><option value="darken">Затемнение</option><option value="lighten">Осветление</option><option value="color-dodge">Осветление основы</option><option value="color-burn">Затемнение основы</option><option value="hard-light">Жёсткий свет</option><option value="soft-light">Мягкий свет</option><option value="difference">Разница</option><option value="exclusion">Исключение</option><option value="hue">Тон</option><option value="saturation">Насыщенность</option><option value="color">Цвет</option><option value="luminosity">Яркость</option></select></label>
          <div className="toolbar-line"><button className="tool-btn" disabled={!selection && polygonSelection.length<3} onClick={()=>{if(polygonSelection.length>=3)updateSelected({maskPolygon:polygonSelection.map(p=>({...p})),maskRect:undefined,maskInverted:false});else if(selection)updateSelected({maskRect:{...selection},maskPolygon:undefined,maskInverted:false});}}>Создать маску из выделения</button><button className="tool-btn" disabled={!selected.maskRect && !selected.maskPolygon} onClick={()=>updateSelected({maskInverted:!selected.maskInverted})}>Инвертировать маску</button><button className="tool-btn" disabled={!selected.maskRect && !selected.maskPolygon} onClick={()=>updateSelected({maskRect:undefined,maskPolygon:undefined,maskInverted:false})}>Снять маску</button></div>{(selected.maskRect||selected.maskPolygon)&&<small>Активна {selected.maskInverted?"инвертированная ":""}{selected.maskPolygon?"маска по контуру":"прямоугольная маска"} слоя</small>}
          <label>Поворот слоя, градусы<input type="number" min="-360" max="360" value={selected.rotation || 0} onChange={event=>updateSelected({rotation:Math.max(-360,Math.min(360,Number(event.target.value)||0))})}/></label>
          <input aria-label="Точный поворот слоя" type="range" min="-180" max="180" value={Math.max(-180,Math.min(180,selected.rotation||0))} onChange={event => updateSelected({ rotation: Number(event.target.value) })} />
          <div className="toolbar-line"><button className="tool-btn" onClick={() => updateSelected({rotation:((selected.rotation||0)+90)%360})}>Повернуть +90°</button><button className="tool-btn" onClick={() => updateSelected({rotation:((selected.rotation||0)-90+360)%360})}>−90°</button><button className="tool-btn" onClick={()=>updateSelected({rotation:0,flipX:false,flipY:false})}>Сбросить трансформацию</button></div>
          <div className="toolbar-line"><button className="tool-btn" onClick={() => updateSelected({flipX:!selected.flipX})}>Отразить ↔</button><button className="tool-btn" onClick={() => updateSelected({flipY:!selected.flipY})}>Отразить ↕</button></div>
          <label>Положение X, px<input type="number" min="0" max={Math.max(0,base.width-1)} value={Math.round(selected.x)} onChange={event=>updateSelected({x:Math.max(0,Math.min(base.width-1,Number(event.target.value)||0))})}/></label>
          <label>Положение Y, px<input type="number" min="0" max={Math.max(0,(base.height||1)-1)} value={Math.round(selected.y)} onChange={event=>updateSelected({y:Math.max(0,Math.min((base.height||1)-1,Number(event.target.value)||0))})}/></label>
          {selected.type === "image" && selected.id !== base.id && <label>Ширина, px<input type="number" min="20" max={base.width*2} value={Math.round(selected.width)} onChange={event=>updateSelected({width:Math.max(20,Math.min(base.width*2,Number(event.target.value)||20))})}/></label>}
          {selected.type === "text" && <>
            <label>Размер текста <b>{selected.fontSize}px</b><input type="range" min="12" max="160" value={selected.fontSize || 42} onChange={event => updateSelected({ fontSize: Number(event.target.value) })} /></label>
            <label>Шрифт<select value={selected.fontFamily || "Arial"} onChange={event=>updateSelected({fontFamily:event.target.value})}><option>Arial</option><option>Georgia</option><option>Times New Roman</option><option>Verdana</option><option>Courier New</option></select></label>
            <label>Начертание<select value={selected.fontWeight || "normal"} onChange={event=>updateSelected({fontWeight:event.target.value as "normal"|"bold"})}><option value="normal">Обычный</option><option value="bold">Полужирный</option></select></label>
            <label>Стиль<select value={selected.fontStyle || "normal"} onChange={event=>updateSelected({fontStyle:event.target.value as "normal"|"italic"})}><option value="normal">Прямой</option><option value="italic">Курсив</option></select></label>
            <label>Цвет текста <input type="color" value={selected.color || "#ffffff"} onChange={event => updateSelected({ color: event.target.value })} /></label>
            <label>Текст<input type="text" value={selected.text || ""} onChange={event => updateSelected({ text: event.target.value, name: event.target.value.slice(0, 24) })} /></label>
          </>}
        </section>}
        <section className="photo-adjust">
          <h4>Кисть и маска слоя</h4><p className="tool-hint">Включите «Выбор объекта» и нажмите на слой на холсте, чтобы выбрать его. Затем используйте «Перемещение слоя» или «Изменить размер». Для изменения ширины изображения или размера текста включите «Изменить размер» и потяните по холсту по диагонали или в сторону — пропорции изображения сохраняются. Ластик доступен для выбранного слоя изображения.</p>
          <label>Цвет кисти<input type="color" value={brushColor} onChange={event => setBrushColor(event.target.value)} /></label>
          <label>Размер <b>{brushSize}px</b><input type="range" min="1" max="80" value={brushSize} onChange={event => setBrushSize(Number(event.target.value))} /></label>
          <label>Кисть <select value={brushPreset} onChange={event => setBrushPreset(event.target.value as typeof brushPreset)}><option value="hard">Жёсткая</option><option value="soft">Мягкая</option><option value="marker">Маркер</option><option value="pencil">Карандаш</option></select></label>
          <label>Непрозрачность <b>{brushOpacity}%</b><input type="range" min="1" max="100" value={brushOpacity} onChange={event => setBrushOpacity(Number(event.target.value))} /></label>
          <div className="toolbar-line"><button className="tool-btn" disabled={!strokes.length} onClick={() => { const last = strokes[strokes.length - 1]; if (!last) return; setStrokes(strokes.slice(0, -1)); setRedoStrokes([...redoStrokes, last]); }}>Отменить действие</button><button className="tool-btn" disabled={!redoStrokes.length} onClick={() => { const last = redoStrokes[redoStrokes.length - 1]; if (!last) return; setRedoStrokes(redoStrokes.slice(0, -1)); setStrokes([...strokes, last]); }}>Повторить действие</button></div>
          <button className="tool-btn" disabled={!strokes.length} onClick={() => { pushDocumentHistory(); setStrokes([]); setRedoStrokes([]); }}>Очистить рисунок</button>
        </section>
        <section className="photo-adjust">
          <h4>Коррекция основного фото</h4>
          {[[ "Яркость", brightness, setBrightness ], [ "Контраст", contrast, setContrast ], [ "Насыщенность", saturate, setSaturate ], [ "Чёрно-белое", gray, setGray ]].map(([label, value, setter]: any) =>
            <label key={label}>{label}<b>{value}%</b><input type="range" min="0" max="200" value={value} onChange={event => setter(Number(event.target.value))} /></label>
          )}
        </section>
      </aside>
    </div> : <div className="empty-tool"><h3>Редактор изображений</h3><p>Откройте фото. Можно добавлять изображения и текст отдельными слоями, менять их порядок, видимость, прозрачность и положение, а затем экспортировать общий результат.</p></div>}
    <p className="tool-hint">Работа автоматически сохраняется в браузере; для переноса на другое устройство сохраняйте проект в файл JSON и открывайте его позже через «Открыть проект». Проект включает изображения, слои, текст, коррекцию, кисть, выделение, положение и размер объектов, маски. Кисть рисует поверх композиции, а ластик создаёт обратимую маску выбранного слоя изображения. Маски текста и сложные маски пока не поддерживаются.</p>
  </div>;
}
