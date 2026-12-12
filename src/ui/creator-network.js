const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createCreatorNetwork(root, options = {}) {
  if (!root) return { destroy() {}, selectNode() {} };
  const nodes = (options.nodes || []).map((node, index) => ({
    ...node, x: Math.cos(index * 2.39996) * (42 + Math.sqrt(index) * 20),
    y: Math.sin(index * 2.39996) * (32 + Math.sqrt(index) * 16),
    vx: 0, vy: 0, radius: clamp(5 + Math.sqrt(node.trackCount || 1) * 1.25, 6, 15)
  }));
  const edges = (options.edges || []).map((edge, index) => ({ ...edge, index }));
  const canvas = root.querySelector("canvas");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return { destroy() {}, selectNode() {} };

  let width = 0, height = 0, dpr = 1, scale = 1, offsetX = 0, offsetY = 0;
  let selected = -1, dragging = -1, pointerStart = null, moved = false;
  let animation = 0, destroyed = false, lastTime = 0;
  const pointers = new Map();
  const neighbors = new Set();
  const connectedEdges = new Set();
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let motionMode = ["soft", "silk"].includes(options.motionMode) ? "soft" : "plastic";
  const initialPositions = nodes.map((node) => ({ x: node.x, y: node.y }));

  function resize() {
    const rect = root.getBoundingClientRect();
    const measuredWidth = root.clientWidth || rect.width || root.parentElement?.clientWidth || window.innerWidth;
    const measuredHeight = root.clientHeight || rect.height || 430;
    width = Math.max(1, measuredWidth);
    height = Math.max(260, measuredHeight);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    if (!offsetX && !offsetY) { offsetX = width / 2; offsetY = height / 2; }
    draw();
  }

  function world(point) {
    return { x: (point.x - offsetX) / scale, y: (point.y - offsetY) / scale };
  }
  function screen(node) {
    return { x: offsetX + node.x * scale, y: offsetY + node.y * scale };
  }
  function nodeAt(point) {
    let found = -1, best = Infinity;
    nodes.forEach((node, index) => {
      const p = screen(node);
      const distance = Math.hypot(point.x - p.x, point.y - p.y);
      const hit = Math.max(15, node.radius * scale + 5);
      if (distance < hit && distance < best) { found = index; best = distance; }
    });
    return found;
  }
  function setSelection(index) {
    selected = index;
    neighbors.clear(); connectedEdges.clear();
    if (index >= 0) edges.forEach((edge, edgeIndex) => {
      if (edge.a === index || edge.b === index) {
        neighbors.add(edge.a === index ? edge.b : edge.a);
        connectedEdges.add(edgeIndex);
      }
    });
    draw();
  }
  function draw() {
    if (destroyed || !ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const bg = ctx.createRadialGradient(width * .5, height * .48, 5, width * .5, height * .48, Math.max(width, height) * .72);
    bg.addColorStop(0, "rgba(132,112,210,.09)");
    bg.addColorStop(1, "rgba(132,112,210,0)");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);

    edges.forEach((edge, index) => {
      const a = nodes[edge.a], b = nodes[edge.b];
      if (!a || !b) return;
      const p = screen(a), q = screen(b);
      const dx = q.x - p.x, dy = q.y - p.y, length = Math.max(1, Math.hypot(dx, dy));
      const bend = ((edge.index % 7) - 3) * Math.min(13, length * .045);
      const cx = (p.x + q.x) / 2 - dy / length * bend;
      const cy = (p.y + q.y) / 2 + dx / length * bend;
      const active = dragging >= 0 ? false : selected >= 0 && connectedEdges.has(index);
      const dim = selected >= 0 && !active;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(cx, cy, q.x, q.y);
      ctx.strokeStyle = active ? "rgba(244,198,112,.92)" : dim ? "rgba(132,145,168,.07)" : "rgba(133,155,202,.22)";
      ctx.lineWidth = active ? 1.8 : Math.min(1.4, .65 + (edge.shared || 1) * .12);
      ctx.stroke();
    });

    nodes.forEach((node, index) => {
      const p = screen(node);
      const isDragged = dragging === index;
      const isSelected = dragging >= 0 ? isDragged : selected === index;
      const isNeighbor = dragging < 0 && selected >= 0 && neighbors.has(index);
      const dim = dragging >= 0 ? !isDragged : selected >= 0 && !isSelected && !isNeighbor;
      const radius = node.radius * Math.min(1.35, Math.max(.82, scale));
      ctx.globalAlpha = dim ? .2 : 1;
      if (isSelected) {
        ctx.beginPath(); ctx.arc(p.x, p.y, radius + 8, 0, Math.PI * 2);
        ctx.strokeStyle = "#f4c670"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.shadowColor = "#f4c670"; ctx.shadowBlur = 18;
      } else if (isNeighbor) {
        ctx.shadowColor = "#78b9e8"; ctx.shadowBlur = 10;
      } else ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "#f4c670" : isNeighbor ? "#78b9e8" : "#8b83c9";
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.globalAlpha = dim ? .12 : 1;
      const showLabel = scale > .68 || node.degree >= 3 || isSelected || isNeighbor;
      if (showLabel) {
        ctx.font = (isSelected ? "600 12px" : "500 10px") + ' system-ui, sans-serif';
        ctx.textAlign = "left"; ctx.textBaseline = "middle";
        ctx.lineWidth = 3; ctx.strokeStyle = "rgba(17,20,32,.82)";
        ctx.strokeText(node.name, p.x + radius + 6, p.y);
        ctx.fillStyle = isSelected ? "#f4c670" : isNeighbor ? "#a9d9fa" : "#d7d9e4";
        ctx.fillText(node.name, p.x + radius + 6, p.y);
      }
      ctx.globalAlpha = 1;
    });
    const zoomLabel = root.querySelector(".network-zoom-level");
    if (zoomLabel) zoomLabel.textContent = Math.round(scale * 100) + "%";
    ctx.fillStyle = "rgba(150,160,184,.75)";
    ctx.font = "10px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText("Drag nodes · Pinch or scroll to zoom · Drag empty space to pan", 12, height - 13);
  }

  function tick(time) {
    if (destroyed) return;
    const dt = Math.min(2, (time - (lastTime || time)) / 16.67 || 1);
    lastTime = time;
    if (!reduceMotion) {
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (i !== dragging) {
          const soft = motionMode === "soft";
          let fx = -a.x * (soft ? .00065 : .0022), fy = -a.y * (soft ? .00065 : .0022);
          for (let j = i + 1; j < nodes.length; j++) {
            const b = nodes[j], dx = a.x - b.x, dy = a.y - b.y;
            const distance = Math.max(10, Math.hypot(dx, dy));
            const force = (soft ? 72 : 210) / (distance * distance);
            let pushX = dx * force, pushY = dy * force;
            if (distance < 78) {
              const collision = (78 - distance) * (soft ? .00055 : .002);
              pushX += dx / distance * collision;
              pushY += dy / distance * collision;
            }
            fx += pushX; fy += pushY;
            if (j !== dragging) { b.vx -= pushX * dt; b.vy -= pushY * dt; }
          }
          // Soft is deliberately overdamped: it glides into place instead of storing spring energy.
          const damping = soft ? .72 : .91;
          const maxSpeed = soft ? 1.15 : 5;
          a.vx = clamp((a.vx + fx * dt) * damping, -maxSpeed, maxSpeed);
          a.vy = clamp((a.vy + fy * dt) * damping, -maxSpeed, maxSpeed);
          a.x += a.vx * dt; a.y += a.vy * dt;
        }
      }
      edges.forEach(edge => {
        const a = nodes[edge.a], b = nodes[edge.b];
        if (!a || !b) return;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(1, Math.hypot(dx, dy));
        const target = 105 - Math.min(35, (edge.shared || 1) * 5);
        const force = (d - target) * (motionMode === "soft" ? .000055 : .0008);
        if (edge.a !== dragging) { a.vx += dx * force * dt; a.vy += dy * force * dt; }
        if (edge.b !== dragging) { b.vx -= dx * force * dt; b.vy -= dy * force * dt; }
      });
      // Keep the connected cluster's centroid inside the viewport; individual nodes may extend beyond it.
      if (nodes.length) {
        const center = nodes.reduce((sum,node)=>({x:sum.x+node.x/nodes.length,y:sum.y+node.y/nodes.length}),{x:0,y:0});
        const screenCenter = screen(center);
        const margin = 34;
        const shiftX = screenCenter.x < margin ? margin-screenCenter.x : screenCenter.x > width-margin ? width-margin-screenCenter.x : 0;
        const shiftY = screenCenter.y < margin ? margin-screenCenter.y : screenCenter.y > height-margin ? height-margin-screenCenter.y : 0;
        if (shiftX || shiftY) {
          const worldShiftX = shiftX / scale, worldShiftY = shiftY / scale;
          nodes.forEach((node)=>{node.x+=worldShiftX;node.y+=worldShiftY;});
        }
      }
    }
    draw();
    animation = requestAnimationFrame(tick);
  }

  function pointFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function notifyNodeClick(index) {
    if (root.dataset.creatorDetailOpen === "true") options.onNodeClick?.(index);
  }

  function onPointerDown(event) {
    canvas.setPointerCapture?.(event.pointerId);
    const p = pointFromEvent(event);
    pointers.set(event.pointerId, p);
    pointerStart = { x: p.x, y: p.y, offsetX, offsetY, scale, node: nodeAt(p), id: event.pointerId };
    moved = false;
    if (pointers.size === 1 && pointerStart.node >= 0) {
      dragging = pointerStart.node;
      nodes[dragging].vx = nodes[dragging].vy = 0;
      draw();
    }
  }
  function onPointerMove(event) {
    if (!pointers.has(event.pointerId)) return;
    const p = pointFromEvent(event), previous = pointers.get(event.pointerId);
    pointers.set(event.pointerId, p);
    if (pointers.size >= 2) {
      const pts = [...pointers.values()];
      const oldPts = [...pointers.entries()].filter(([id]) => id !== event.pointerId).map(([,v]) => v);
      const other = oldPts[0];
      if (other) {
        const oldDistance = Math.max(1, Math.hypot(previous.x - other.x, previous.y - other.y));
        const newDistance = Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
        const factor = newDistance / oldDistance;
        const center = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 };
        const wx = (center.x - offsetX) / scale, wy = (center.y - offsetY) / scale;
        scale = clamp(scale * factor, .35, 3.2);
        offsetX = center.x - wx * scale; offsetY = center.y - wy * scale;
        moved = true; draw();
      }
      return;
    }
    if (!pointerStart || pointerStart.id !== event.pointerId) return;
    const dx = p.x - pointerStart.x, dy = p.y - pointerStart.y;
    if (Math.hypot(dx, dy) > 4) moved = true;
    if (dragging >= 0) {
      const w = world(p); nodes[dragging].x = w.x; nodes[dragging].y = w.y;
      nodes[dragging].vx = nodes[dragging].vy = 0; draw();
    } else if (moved) {
      offsetX = pointerStart.offsetX + dx; offsetY = pointerStart.offsetY + dy; draw();
    }
  }
  function onPointerUp(event) {
    const p = pointFromEvent(event);
    if (pointers.size <= 1 && pointerStart && pointerStart.id === event.pointerId) {
      if (dragging >= 0) {
        const wasDrag = moved;
        const index = dragging; dragging = -1;
        if (!wasDrag) { setSelection(index); notifyNodeClick(index); }
        else draw();
      } else if (!moved) {
        const index = nodeAt(p);
        setSelection(index);
        if (index >= 0) notifyNodeClick(index);
      }
    }
    pointers.delete(event.pointerId);
    if (pointers.size === 0) { pointerStart = null; dragging = -1; moved = false; draw(); }
  }
  function onWheel(event) {
    event.preventDefault();
    const p = pointFromEvent(event), wx = (p.x - offsetX) / scale, wy = (p.y - offsetY) / scale;
    scale = clamp(scale * Math.exp(-event.deltaY * .001), .35, 3.2);
    offsetX = p.x - wx * scale; offsetY = p.y - wy * scale; draw();
  }
  function onDoubleClick(event) {
    const index = nodeAt(pointFromEvent(event));
    if (index >= 0) { setSelection(index); notifyNodeClick(index); }
    else { scale = 1; offsetX = width / 2; offsetY = height / 2; draw(); }
  }
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("dblclick", onDoubleClick);
  const onExternalSelect = (event) => setSelection(Number(event.detail));
  root.addEventListener("creator-network-select", onExternalSelect);
  const detailSlot = document.querySelector("#creator-track-slot");
  const syncDetailMode = () => {
    root.dataset.creatorDetailOpen = detailSlot?.querySelector(".creator-detail") ? "true" : "false";
  };
  syncDetailMode();
  const detailObserver = detailSlot && typeof MutationObserver === "function"
    ? new MutationObserver(syncDetailMode)
    : null;
  detailObserver?.observe(detailSlot, { childList: true, subtree: true });
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(root);
  window.addEventListener("resize", resize, { passive: true });
  resize();
  requestAnimationFrame(() => { if (!destroyed) { resize(); animation = requestAnimationFrame(tick); } });

  return {
    selectNode(index) { if (index >= 0 && index < nodes.length) setSelection(index); },
    clearSelection() { setSelection(-1); },
    resetView() {
      scale = 1; offsetX = width / 2; offsetY = height / 2; dragging = -1;
      nodes.forEach((node, index) => { node.x = initialPositions[index].x; node.y = initialPositions[index].y; node.vx = 0; node.vy = 0; });
      setSelection(-1);
    },
    locateSelected() {
      if (selected < 0 || !nodes[selected]) return;
      const point = nodes[selected];
      offsetX = width / 2 - point.x * scale;
      offsetY = height / 2 - point.y * scale;
      draw();
    },
    setMotionMode(mode) {
      motionMode = ["soft", "silk"].includes(mode) ? "soft" : "plastic";
      nodes.forEach((node) => { node.vx = 0; node.vy = 0; });
      draw();
    },
    destroy() {
      destroyed = true; cancelAnimationFrame(animation); observer?.disconnect(); detailObserver?.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
      root.removeEventListener("creator-network-select", onExternalSelect);
    }
  };
}
