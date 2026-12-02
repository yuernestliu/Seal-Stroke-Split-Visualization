/* The background is painted once at each size. Camera motion only transforms the scene. */
(() => {
  const featuredPositions = {
    安:[0.55,0.40], 光:[0.77,0.27], 山:[0.29,0.24], 水:[0.84,0.58],
    日:[0.65,0.72], 家:[0.46,0.77], 人:[0.16,0.44], 火:[0.92,0.36],
    心:[0.29,0.81],
  };
  const arrows = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};

  function init(glyphs,onSelect) {
    const viewport = document.querySelector('#skyViewport');
    const field = document.querySelector('#skyField');
    const canvas = document.querySelector('#skyCanvas');
    const selection = document.querySelector('#skySelection');
    const focusRing = document.querySelector('#skyStarFocus');
    const status = document.querySelector('#skyStatus');
    const zoomIn = document.querySelector('#skyZoomIn');
    const zoomOut = document.querySelector('#skyZoomOut');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const home = {x:0,y:0,scale:1};
    const nodes = new Map();
    const pointers = new Map();
    const markers = document.createDocumentFragment();
    let camera = home;
    let target = home;
    let savedCamera = null;
    let active = null;
    let focusStar = null;
    let keyboardMode = false;
    let gesture = null;
    let suppressClick = false;
    let width = 0;
    let height = 0;
    let left = 0;
    let top = 0;
    let frame = 0;
    let lastFrame = null;
    let ease = true;
    let seed = 22501;

    function random() {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    const occupied = Object.values(featuredPositions).map(([x,y]) => [x,y,0.045]);
    function scatter() {
      let x, y;
      for (let attempt = 0; attempt < 18; attempt++) {
        x = 0.025 + random() * 0.95;
        y = random() < 0.57
          ? 0.19 + (random() + random()) * 0.29 - (x - 0.5) * 0.26
          : 0.035 + random() * 0.93;
        if (!occupied.some(([px,py,gap]) => (x - px) ** 2 + (y - py) ** 2 < gap ** 2)) break;
      }
      occupied.push([x,y,0.014]);
      return [x,y];
    }

    function place(element,star) {
      element.style.left = (star.x * 100) + '%';
      element.style.top = (star.y * 100) + '%';
    }

    const highlighted = new Set();
    for (const glyph of glyphs) {
      const featured = Object.hasOwn(featuredPositions,glyph.mark) && !highlighted.has(glyph.mark);
      const [x,y] = featured ? featuredPositions[glyph.mark] : scatter();
      const star = {glyph,x,y,light:random(),warm:random() > 0.74};
      if (featured) {
        highlighted.add(glyph.mark);
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.className = 'sky-marker';
        marker.dataset.glyphId = glyph.id;
        marker.tabIndex = -1;
        marker.setAttribute('aria-label','查看 ' + glyph.title);
        const image = document.createElement('img');
        image.alt = '';
        image.decoding = 'async';
        image.src = window.GlyphLibrary.standardVector(glyph);
        marker.append(image);
        place(marker,star);
        markers.append(marker);
        star.marker = marker;
      }
      nodes.set(glyph.id,star);
      if (glyph.mark === '安' || !focusStar) focusStar = star;
    }
    field.append(markers);
    viewport.dataset.glyphCount = nodes.size;

    function drawStars() {
      if (!width || !height) return;
      const density = Math.min(window.devicePixelRatio || 1,2);
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      const context = canvas.getContext('2d');
      if (!context) return;
      context.scale(density,density);
      for (const star of nodes.values()) {
        if (star.marker) continue;
        context.globalAlpha = 0.22 + star.light * 0.72;
        context.fillStyle = star.warm ? '#e1c192' : '#c6dbe1';
        context.beginPath();
        context.arc(star.x * width,star.y * height,0.62 + star.light * 0.83,0,Math.PI * 2);
        context.fill();
      }
    }

    function render() {
      field.style.transform = 'translate3d(' + camera.x + 'px,' + camera.y + 'px,0) scale(' + camera.scale + ')';
      if (keyboardMode && focusStar) {
        focusRing.style.left = (width / 2 + camera.x + (focusStar.x - 0.5) * width * camera.scale) + 'px';
        focusRing.style.top = (height / 2 + camera.y + (focusStar.y - 0.5) * height * camera.scale) + 'px';
      }
    }

    function tick(time) {
      const progress = ease ? 1 - Math.exp(-Math.min(50,lastFrame === null ? 16 : time - lastFrame) / 72) : 1;
      lastFrame = time;
      camera = {
        x:camera.x + (target.x - camera.x) * progress,
        y:camera.y + (target.y - camera.y) * progress,
        scale:camera.scale + (target.scale - camera.scale) * progress,
      };
      const settled = Math.abs(target.x - camera.x) < 0.2 && Math.abs(target.y - camera.y) < 0.2 &&
        Math.abs(target.scale - camera.scale) < 0.0008;
      if (settled) camera = target;
      render();
      frame = settled ? 0 : requestAnimationFrame(tick);
      if (settled) lastFrame = null;
    }

    function moveTo(next,animate) {
      target = next;
      ease = animate;
      const maxZoom = target.scale >= 4;
      const minZoom = target.scale <= 1;
      if (zoomIn.disabled !== maxZoom) zoomIn.disabled = maxZoom;
      if (zoomOut.disabled !== minZoom) zoomOut.disabled = minZoom;
      if (reducedMotion.matches) {
        camera = target;
        render();
      } else if (!frame) frame = requestAnimationFrame(tick);
    }

    function bounded(x,y,scale) {
      const limitX = width * (scale - 0.65) / 2;
      const limitY = height * (scale - 0.65) / 2;
      return {x:Math.max(-limitX,Math.min(limitX,x)),y:Math.max(-limitY,Math.min(limitY,y)),scale};
    }

    function zoomFrom(start,factor,from,to = from) {
      const scale = Math.min(4,Math.max(1,start.scale * factor));
      const ratio = scale / start.scale;
      return bounded(to.x - (from.x - start.x) * ratio,to.y - (from.y - start.y) * ratio,scale);
    }

    function zoom(factor,point = {x:0,y:0}) {
      const next = zoomFrom(target,factor,point);
      if (target.scale !== next.scale) moveTo(next.scale === 1 ? home : next,true);
    }

    function pointAt(event) {
      return {x:event.clientX - left - width / 2,y:event.clientY - top - height / 2};
    }

    function nearest(point) {
      let closest = null;
      let distance = 13 ** 2;
      for (const star of nodes.values()) {
        const dx = (star.x - 0.5) * width * camera.scale + camera.x - point.x;
        const dy = (star.y - 0.5) * height * camera.scale + camera.y - point.y;
        const square = dx * dx + dy * dy;
        if (square < distance) {closest = star; distance = square;}
      }
      return closest;
    }

    function setKeyboardMode(enabled) {
      keyboardMode = enabled;
      focusRing.hidden = !enabled;
      if (enabled && focusStar) {
        status.textContent = focusStar.glyph.title;
        render();
      }
    }

    zoomIn.addEventListener('click',() => zoom(1.45));
    zoomOut.addEventListener('click',() => zoom(1 / 1.45));
    document.querySelector('#skyReset').addEventListener('click',() => moveTo(home,true));
    viewport.addEventListener('wheel',event => {
      if (event.metaKey) return;
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * height : event.deltaY;
      zoom(Math.exp(-Math.max(-160,Math.min(160,delta)) * 0.003),pointAt(event));
    },{passive:false});

    function twoPointers() {
      const [a,b] = pointers.values();
      return {mid:{x:(a.x + b.x) / 2,y:(a.y + b.y) / 2},distance:Math.hypot(a.x - b.x,a.y - b.y)};
    }

    viewport.addEventListener('pointerdown',event => {
      if (event.button !== 0 || pointers.size === 2) return;
      setKeyboardMode(false);
      const point = pointAt(event);
      pointers.set(event.pointerId,point);
      if (pointers.size === 1) {
        suppressClick = false;
        gesture = {point,camera};
      } else {
        suppressClick = true;
        const pinch = twoPointers();
        gesture = {...pinch,camera};
        for (const id of pointers.keys()) viewport.setPointerCapture(id);
      }
    });
    viewport.addEventListener('pointermove',event => {
      const point = pointAt(event);
      if (!pointers.has(event.pointerId)) {
        if (!pointers.size && event.pointerType === 'mouse') {
          viewport.classList.toggle('sky-targetable',Boolean(nearest(point)));
        }
        return;
      }
      pointers.set(event.pointerId,point);
      if (pointers.size === 2) {
        const now = twoPointers();
        if (gesture.distance > 0) moveTo(zoomFrom(gesture.camera,now.distance / gesture.distance,gesture.mid,now.mid),false);
        return;
      }
      const dx = point.x - gesture.point.x;
      const dy = point.y - gesture.point.y;
      if (!suppressClick && Math.hypot(dx,dy) < 5) return;
      if (!suppressClick) {
        suppressClick = true;
        viewport.setPointerCapture(event.pointerId);
      }
      viewport.classList.add('sky-dragging');
      moveTo(bounded(gesture.camera.x + dx,gesture.camera.y + dy,gesture.camera.scale),false);
    });
    function endPointer(event) {
      if (!pointers.delete(event.pointerId)) return;
      const point = pointers.values().next().value;
      gesture = point ? {point,camera:target} : null;
      if (!point) viewport.classList.remove('sky-dragging');
    }
    for (const name of ['pointerup','pointercancel','lostpointercapture']) viewport.addEventListener(name,endPointer);
    viewport.addEventListener('pointerleave',event => {
      if (!suppressClick) endPointer(event);
    });
    viewport.addEventListener('click',event => {
      const marker = event.target.closest('.sky-marker');
      if (suppressClick && event.detail !== 0) return;
      const star = marker ? nodes.get(marker.dataset.glyphId) : nearest(pointAt(event));
      if (star) onSelect(star.glyph.id);
    });

    viewport.addEventListener('focusin',event => {
      if (event.target === viewport && viewport.matches(':focus-visible')) setKeyboardMode(true);
    });
    viewport.addEventListener('blur',() => setKeyboardMode(false));
    viewport.addEventListener('keydown',event => {
      const direction = arrows[event.key];
      if (event.key === '+' || event.key === '=') {event.preventDefault(); zoom(1.45); return;}
      if (event.key === '-') {event.preventDefault(); zoom(1 / 1.45); return;}
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (focusStar) onSelect(focusStar.glyph.id);
        return;
      }
      if (!direction || !focusStar) return;
      event.preventDefault();
      let closest = null;
      let score = Infinity;
      for (const star of nodes.values()) {
        const dx = (star.x - focusStar.x) * width;
        const dy = (star.y - focusStar.y) * height;
        const forward = dx * direction[0] + dy * direction[1];
        if (forward <= 0) continue;
        const cost = (dx * dx + dy * dy) / forward;
        if (cost < score) {closest = star; score = cost;}
      }
      if (!closest) return;
      focusStar = closest;
      setKeyboardMode(true);
      const x = (closest.x - 0.5) * width * target.scale + target.x;
      const y = (closest.y - 0.5) * height * target.scale + target.y;
      if (Math.abs(x) > width * 0.46 || Math.abs(y) > height * 0.44) {
        moveTo(bounded(target.x - x,target.y - y,target.scale),true);
      }
    });

    function center(animate) {
      if (!active) return;
      const narrow = width <= 760;
      const scale = Math.max(2.3,savedCamera.scale);
      moveTo({
        x:width * (narrow ? 0 : -0.22) - (active.x - 0.5) * width * scale,
        y:height * (narrow ? -0.3 : 0) - (active.y - 0.5) * height * scale,
        scale,
      },animate);
    }

    function clearSelection() {
      if (active?.marker) active.marker.classList.remove('sky-marker-current');
      selection.hidden = true;
      active = null;
    }

    function select(id) {
      clearSelection();
      savedCamera ||= target;
      active = nodes.get(id);
      if (!active) return;
      focusStar = active;
      if (active.marker) active.marker.classList.add('sky-marker-current');
      selection.querySelector('img').src = window.GlyphLibrary.standardVector(active.glyph);
      place(selection,active);
      selection.hidden = false;
      center(true);
    }

    function restore() {
      clearSelection();
      moveTo(savedCamera || target,true);
      savedCamera = null;
    }

    function resize() {
      ({width,height,left,top} = viewport.getBoundingClientRect());
      drawStars();
      if (active) center(false);
      else moveTo(bounded(target.x,target.y,target.scale),false);
    }
    window.addEventListener('resize',resize);
    resize();
    return {select,restore};
  }

  window.SealSky = {init};
})();
