(() => {
  const {glyphs,byId} = window.GlyphLibrary;
  window.ComponentDeriver.annotate(glyphs);
  const $ = selector => document.querySelector(selector);
  const state = {selectedId:null,split:false,query:'',scope:'500',catalogLimit:96};
  const sky = window.SealSky.init(window.GlyphLibrary.standardGlyphs,selectGlyph);
  const detail = $('#glyphDetail');
  let returnFocus = null;
  const current = () => byId.get(state.selectedId);
  function paintStage() {
    window.GlyphUI.renderImage(current(),state);
    $('#splitGlyph').setAttribute('aria-expanded',String(state.split));
    const kind = window.GlyphLibrary.splitKind(current());
    $('#splitStrokes').setAttribute('aria-label',kind === 'parts' ? '拆开的候选部件' : '拆开的独立笔段');
    $('#splitGlyph').disabled = !kind;
    $('#splitGlyph').innerHTML = state.split ? '合字 <span aria-hidden="true">↑</span>' : kind === 'parts' ? '拆部件 <span aria-hidden="true">↓</span>' : kind ? '拆笔 <span aria-hidden="true">↓</span>' : '拆分待完成';
    $('#splitStrokes').hidden = !state.split;
  }
  function paintCatalog() {
    const scope = window.GlyphLibrary.forScope(state.scope);
    $('#glyphCount').textContent = String(scope.length);
    window.GlyphUI.renderCatalog(scope,state,selectGlyph);
  }
  function paintRelations() {
    if (!current() || !$('#relations').open) return;
    window.RelationsPanel.render({container:$('#relationsPanel'),glyph:current(),glyphs:window.GlyphLibrary.forScope(state.scope),onSelect:selectGlyph});
  }
  function paintGlyph() {
    window.StoryPanel.renderRecord(current(),glyphs,selectGlyph);
    window.GlyphUI.renderSegments(current());
    paintStage(); paintRelations();
  }
  function updateLocation(id) {
    const number = id && window.GlyphLibrary.standardId(byId.get(id));
    const url = id ? `#glyph=${encodeURIComponent(number || id)}` : location.pathname + location.search;
    try {history.pushState(null,'',url);} catch { /* file:// 也可浏览。 */ }
  }
  function selectGlyph(id,updateUrl = true) {
    if (!byId.has(id)) return;
    if (detail.hidden) {
      returnFocus = $('#catalogDialog').open || $('#fortuneDialog').open ? $('#openCatalog') : document.activeElement;
    }
    if (updateUrl && state.selectedId !== id) updateLocation(id);
    state.selectedId = id; state.split = false;
    if ($('#catalogDialog').open) $('#catalogDialog').close();
    detail.hidden = false;
    document.body.classList.add('sky-is-open');
    sky.select(id);
    paintGlyph();
    $('#detailScroll').scrollTop = 0;
    $('#closeGlyph').focus({preventScroll:true});
  }
  function closeGlyph(updateUrl = true) {
    if (detail.hidden) return;
    state.selectedId = null;
    detail.hidden = true;
    document.body.classList.remove('sky-is-open','template-focus-active');
    sky.restore();
    if (updateUrl) updateLocation(null);
    (returnFocus && returnFocus !== document.body ? returnFocus : $('#openCatalog')).focus({preventScroll:true});
  }
  function restoreLocation() {
    const id = window.GlyphLibrary.resolveId(new URLSearchParams(location.hash.slice(1)).get('glyph'));
    if (byId.has(id)) {
      if (id !== state.selectedId) selectGlyph(id,false);
    } else closeGlyph(false);
  }
  $('#closeGlyph').addEventListener('click',() => closeGlyph());
  $('#relations').addEventListener('toggle',paintRelations);
  window.addEventListener('keydown',event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !$('#catalogDialog').open && !$('#fortuneDialog').open) closeGlyph();
  });
  $('#splitGlyph').addEventListener('click',() => {state.split = !state.split; paintStage();});
  $('#randomGlyph').addEventListener('click',() => {
    window.FortuneDraw.open(window.GlyphLibrary.forScope(state.scope),id => selectGlyph(id));
  });
  $('#openCatalog').addEventListener('click',() => {paintCatalog(); $('#catalogDialog').showModal(); $('#glyphSearch').focus();});
  $('#closeCatalog').addEventListener('click',() => $('#catalogDialog').close());
  $('#catalogDialog').addEventListener('click',event => {
    if (event.target !== $('#catalogDialog')) return;
    const rect = event.target.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.target.close();
  });
  $('#glyphSearch').addEventListener('input',event => {state.query = event.target.value; state.catalogLimit = 96; paintCatalog();});
  document.querySelectorAll('[data-library-scope]').forEach(button => button.addEventListener('click',() => {
    state.scope = button.dataset.libraryScope; state.catalogLimit = 96;
    document.querySelectorAll('[data-library-scope]').forEach(b => b.setAttribute('aria-pressed',String(b === button)));
    paintCatalog(); paintRelations();
  }));
  $('#catalogMore').addEventListener('click',() => {state.catalogLimit += 96; paintCatalog();});
  window.addEventListener('hashchange',restoreLocation);
  restoreLocation();
  if (document.fonts && window.SEAL_FONT) {
    document.fonts.load('200px "Chongxi Seal"','宇').then(faces => {
      if (!faces.length) return;
      window.SEAL_FONT.ready = true;
      if (current()) paintStage();
      if ($('#catalogDialog').open) paintCatalog();
    }).catch(() => { /* 字体未加载时显示样本 SVG。 */ });
  }
})();
